import bpy
import math
import os
import sys
import numpy as np


def srgb(value):
    value = max(0.0, min(1.0, value))
    return value * 12.92 if value <= 0.0031308 else 1.055 * (value ** (1.0 / 2.4)) - 0.055


def azure_mask(image, mask_path):
    width, height = image.size
    linear = np.asarray(image.pixels[:], dtype=np.float32).reshape((-1, 4))[:, :3]
    rgb = np.where(linear <= 0.0031308, 12.92 * linear, 1.055 * np.power(np.maximum(linear, 0), 1.0 / 2.4) - 0.055)
    maximum = np.max(rgb, axis=1)
    minimum = np.min(rgb, axis=1)
    delta = maximum - minimum
    saturation = np.divide(delta, maximum, out=np.zeros_like(delta), where=maximum > 0)
    hue = np.zeros_like(maximum)
    red, green, blue = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    red_max = (maximum == red) & (delta > 0)
    green_max = (maximum == green) & (delta > 0)
    blue_max = (maximum == blue) & (delta > 0)
    hue[red_max] = ((green[red_max] - blue[red_max]) / delta[red_max]) % 6
    hue[green_max] = (blue[green_max] - red[green_max]) / delta[green_max] + 2
    hue[blue_max] = (red[blue_max] - green[blue_max]) / delta[blue_max] + 4
    hue *= 60.0
    marked = (hue >= 195.0) & (hue <= 225.0) & (saturation >= 0.25) & (maximum >= 0.25)
    coverage = float(np.count_nonzero(marked)) / (width * height)
    rgba = np.empty((width * height, 4), dtype=np.float32)
    rgba[:, :3] = marked[:, None]
    rgba[:, 3] = 1.0
    print('Team-colour mask coverage: {:.2f}% ({:.0f}–{:.0f}° hue, saturation ≥0.25, value ≥0.25)'.format(coverage * 100.0, 195, 225))
    mask = bpy.data.images.new('team_colour_mask.png', width=width, height=height, alpha=False, float_buffer=False)
    mask.pixels.foreach_set(rgba.reshape(-1))
    mask.filepath_raw = mask_path
    mask.file_format = 'PNG'
    mask.save()


def main():
    args = sys.argv[sys.argv.index('--') + 1:]
    source, output, mask_path, max_edge, tier = args
    max_edge = int(max_edge)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    existing_objects = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=source)
    imported_objects = set(bpy.data.objects) - existing_objects
    for obj in list(bpy.data.objects):
        if obj not in imported_objects:
            bpy.data.objects.remove(obj, do_unlink=True)
    if not imported_objects:
        raise RuntimeError('The GLB importer did not create any objects.')

    base_images = []
    for material in bpy.data.materials:
        if not material.use_nodes or not material.node_tree:
            continue
        nodes = material.node_tree.nodes
        links = material.node_tree.links
        for node in list(nodes):
            if node.type == 'TEX_IMAGE' and node.image:
                name = node.image.name.lower()
                is_normal = 'normal' in name or 'normal' in node.label.lower()
                if is_normal and tier != 'high':
                    for link in list(node.outputs[0].links):
                        links.remove(link)
                    nodes.remove(node)
                elif not is_normal:
                    if any(link.to_node.type == 'BSDF_PRINCIPLED' and link.to_socket.name == 'Base Color' for link in node.outputs['Color'].links):
                        base_images.insert(0, node.image)
                    else:
                        base_images.append(node.image)
        base_socket = next((node for node in nodes if node.type == 'BSDF_PRINCIPLED'), None)
        if base_socket and tier != 'high':
            for link in list(base_socket.inputs['Normal'].links):
                if link.from_node.type == 'TEX_IMAGE' or link.from_node.type == 'NORMAL_MAP':
                    links.remove(link)

    for image in set(base_images):
        width, height = image.size
        longest = max(width, height)
        if longest > max_edge:
            scale = max_edge / longest
            image.scale(max(1, round(width * scale)), max(1, round(height * scale)))
        image.pack()

    if base_images:
        azure_mask(base_images[0], mask_path)
    else:
        raise RuntimeError('No base-colour texture was available to bake a team mask.')

    os.makedirs(os.path.dirname(output), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', export_image_format='JPEG', export_image_quality=85)


if __name__ == '__main__':
    main()
