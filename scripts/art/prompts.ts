import { readFile } from 'node:fs/promises';
import path from 'node:path';

export type PromptSource = 'turnaround-prompts.md' | 'concept-prompts.md';

export interface ArtPrompt {
  id: string;
  title: string;
  source: PromptSource;
  text: string;
  styleBlock?: string;
}

export interface PromptDependencies {
  cwd?: string;
  readFile?: (file: string, encoding: BufferEncoding) => Promise<string>;
}

function slug(title: string): string {
  return title
    .replace(/^\d+\.\s*/, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function codeBlocks(section: string): string[] {
  return [...section.matchAll(/```[^\r\n]*\r?\n([\s\S]*?)\r?\n```/g)].map(match => match[1].trim());
}

function parsePrompts(sourceText: string, source: PromptSource, prefix: string): ArtPrompt[] {
  const styleSection = source === 'turnaround-prompts.md'
    ? sourceText.match(/^## Style block[^\r\n]*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/m)?.[1]
    : undefined;
  const styleBlock = styleSection ? codeBlocks(styleSection)[0] : undefined;
  const headings = [...sourceText.matchAll(/^## (\d+\. [^\r\n]+)\r?$/gm)];
  return headings.flatMap((heading, index) => {
    const start = heading.index! + heading[0].length;
    const end = headings[index + 1]?.index ?? sourceText.length;
    const text = codeBlocks(sourceText.slice(start, end))[0];
    if (!text) return [];
    const title = heading[1].replace(/^\d+\.\s*/, '');
    return [{ id: `${prefix}-${slug(title)}`, title, source, text, ...(styleBlock ? { styleBlock } : {}) }];
  });
}

export async function resolvePromptById(id: string, dependencies: PromptDependencies = {}): Promise<ArtPrompt> {
  const cwd = dependencies.cwd ?? process.cwd();
  const load = dependencies.readFile ?? (async (file, encoding) => readFile(file, encoding));
  const artDir = path.join(cwd, 'design', 'art');
  const docs: Array<[PromptSource, string]> = [
    ['turnaround-prompts.md', 'turnaround'],
    ['concept-prompts.md', 'concept'],
  ];
  for (const [source, prefix] of docs) {
    const contents = await load(path.join(artDir, source), 'utf8');
    const match = parsePrompts(contents, source, prefix).find(prompt => prompt.id === id);
    if (match) return match;
  }
  throw new Error(`Unknown art prompt id "${id}". Use a turnaround-* or concept-* id from design/art prompt headings.`);
}
