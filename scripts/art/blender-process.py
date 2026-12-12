import bpy
import math
import os
import sys


def srgb(value):
    value = max(0.0, min(1.0, value))
    return value * 12.92 if value <= 0.0031308 else 1.055 * (value ** (1.0 / 2.4)) - 0.055


def azure_mask(image, mask_path):
    width, height = image.size
    source = list(image.pixels[:])
    target = (63 / 255.0, 169 / 255.0, 245 / 255.0)
    values = [0.0] * (width * height * 4)
    for pixel in range(width * height):
        index = pixel * 4
        rgb = tuple(srgb(source[index + channel]) for channel in range(3))
        distance = math.sqrt(sum((rgb[channel] - target[channel]) ** 2 for channel in range(3)))
        mark = 1.0 if distance <= 0.28 else 0.0
        values[index:index + 4] = (mark, mark, mark, 1.0)
    mask = bpy.data.images.new('team_colour_mask.png', width=width, height=height, alpha=False, float_buffer=False)
    mask.pixels.foreach_set(values)
    mask.filepath_raw = mask_path
    mask.file_format = 'PNG'
    mask.save()


def main():
    args = sys.argv[sys.argv.index('--') + 1:]
    source, output, mask_path, max_edge, tier = args
    max_edge = int(max_edge)
    bpy.ops.import_scene.gltf(filepath=source)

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
    bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', export_image_format='AUTO')


if __name__ == '__main__':
    main()
