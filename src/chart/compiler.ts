import { parseAlphaTabBytes } from './adapters/alphaTabAdapter';
import { parseAsciiTabText } from './adapters/asciiTabAdapter';
import { parseChordProText } from './adapters/chordProAdapter';
import { parseMidiBytes } from './adapters/midiAdapter';
import type { SourceFormat } from './types';
import { validateAndFinalizeChart, type ValidationResult } from './validator';

export interface CompileFromBytesInput {
  fileName: string;
  bytes: Uint8Array;
  defaultBpm?: number;
  formatOverride?: SourceFormat;
}

export interface CompileFromTextInput {
  fileName: string;
  text: string;
  defaultBpm?: number;
  formatOverride?: SourceFormat;
}

export function detectFormatFromFilename(fileName: string, textSample?: string): SourceFormat {
  const lower = fileName.trim().toLowerCase();
  if (/\.(gp|gpx|gp3|gp4|gp5|gp6|gp7|gp8)$/.test(lower)) return 'gp';
  if (/\.(xml|musicxml|mxl)$/.test(lower)) return 'musicxml';
  if (/\.(mid|midi)$/.test(lower)) return 'midi';
  if (/\.(cho|chordpro|chopro|crd)$/.test(lower)) return 'chordpro';

  if (textSample) {
    if (/^\s*\{(?:title|t|tempo|bpm|comment|c)\s*:/im.test(textSample) || /\[[A-G][#b]?m?(?:7|maj7|sus4|add9)?\]/.test(textSample)) {
      if (!/^\s*[eEbBgGdDaA]\s*\|/.test(textSample)) {
        return 'chordpro';
      }
    }
    if (/^\s*<score-partwise/im.test(textSample)) return 'musicxml';
  }

  return 'ascii_tab';
}

export async function compileChartFromBytes(input: CompileFromBytesInput): Promise<ValidationResult> {
  const format = input.formatOverride ?? detectFormatFromFilename(input.fileName);
  const defaultBpm = input.defaultBpm ?? 100;

  if (format === 'gp' || format === 'musicxml') {
    const doc = await parseAlphaTabBytes(input.bytes, input.fileName, format);
    return validateAndFinalizeChart(doc);
  }
  if (format === 'midi') {
    const doc = parseMidiBytes(input.bytes, input.fileName);
    return validateAndFinalizeChart(doc);
  }

  const text = new TextDecoder('utf-8').decode(input.bytes);
  return compileChartFromText({
    fileName: input.fileName,
    text,
    defaultBpm,
    formatOverride: format,
  });
}

export async function compileChartFromText(input: CompileFromTextInput): Promise<ValidationResult> {
  const format = input.formatOverride ?? detectFormatFromFilename(input.fileName, input.text);
  const defaultBpm = input.defaultBpm ?? 100;

  if (format === 'musicxml') {
    const bytes = new TextEncoder().encode(input.text);
    const doc = await parseAlphaTabBytes(bytes, input.fileName, 'musicxml');
    return validateAndFinalizeChart(doc);
  }
  if (format === 'chordpro') {
    const doc = parseChordProText(input.text, input.fileName, defaultBpm);
    return validateAndFinalizeChart(doc);
  }
  if (format === 'ascii_tab') {
    const doc = parseAsciiTabText(input.text, input.fileName, defaultBpm);
    return validateAndFinalizeChart(doc);
  }

  throw new Error(`不支持以纯文本方式编译格式：${format}`);
}
