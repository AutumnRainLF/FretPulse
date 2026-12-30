import type { SourceFormat } from './types';

export interface DemoChartPreset {
  id: string;
  label: string;
  fileName: string;
  format: SourceFormat;
  description: string;
  content: string;
}

export const DEMO_CHART_PRESETS: readonly DemoChartPreset[] = [
  {
    id: 'demo-em-riff',
    label: 'ASCII Tab · E 小调入门 Riff',
    fileName: 'starter-em-riff.txt',
    format: 'ascii_tab',
    description: '100 BPM · 4/4 · 含单音、击弦 (h)、12 品与 Em 扫弦',
    content: `Title: Starter E Minor Riff
Artist: FretPulse Demo
BPM: 100
Time: 4/4

e|----------------|------0----0----|
B|----------------|------0----0----|
G|----------------|------0----0----|
D|--------0h2-----|--2---2----2----|
A|--0h2-----------|------2----2----|
E|0-----0-----3-0-|0-----0----0----|

e|12--10--7---0---|0---------------|
B|----------------|0---------------|
G|----------------|0---------------|
D|----------------|2---------------|
A|----------------|2---------------|
E|----------------|0---------------|`,
  },
  {
    id: 'demo-spider-warmup',
    label: 'ASCII Tab · 1-2-3-4 爬格子热身',
    fileName: 'spider-warmup.txt',
    format: 'ascii_tab',
    description: '88 BPM · 4/4 · 6 弦到 1 弦基础手指独立性训练',
    content: `Title: Spider 1-2-3-4 Warm-up
Artist: FretPulse Practice
BPM: 88
Time: 4/4

e|----------------|----------------|1---2---3---4---|
B|----------------|----------------|----------------|
G|----------------|1---2---3---4---|----------------|
D|----------------|----------------|----------------|
A|----1---2---3---|----------------|----------------|
E|1-2-3-4---------|----------------|----------------|

e|----------------|----------------|----------------|
B|----1---2---3---|4---------------|----------------|
G|----------------|----4---3---2---|1---------------|
D|1-2-3-4---------|----------------|----4---3---2---|
A|----------------|----------------|----------------|
E|----------------|----------------|----------------|`,
  },
  {
    id: 'demo-folk-arpeggio',
    label: 'ASCII Tab · 民谣分解和弦',
    fileName: 'folk-arpeggio.txt',
    format: 'ascii_tab',
    description: '84 BPM · 4/4 · Am–F–C–G 八分音符经典分解练习',
    content: `Title: Folk Arpeggio Am-F-C-G
Artist: FretPulse Practice
BPM: 84
Time: 4/4

e|--------0-------|--------1-------|
B|----1-------1---|----1-------1---|
G|--2---2---2---2-|--2---2---2---2-|
D|----------------|3---------------|
A|0---------------|----------------|
E|----------------|----------------|

e|--------0-------|--------3-------|
B|----1-------1---|----0-------0---|
G|--0---0---0---0-|--0---0---0---0-|
D|----------------|----------------|
A|3---------------|----------------|
E|----------------|3---------------|`,
  },
  {
    id: 'demo-rock-power',
    label: 'ASCII Tab · 摇滚强力和弦 Riff',
    fileName: 'rock-power-chords.txt',
    format: 'ascii_tab',
    description: '124 BPM · 4/4 · 推荐搭配过载电吉他音色游玩',
    content: `Title: Rock Power Chords Riff
Artist: FretPulse Practice
BPM: 124
Time: 4/4

e|----------------|----------------|
B|----------------|----------------|
G|----------------|----5---4-------|
D|2---2---5---7---|2---5---4---2---|
A|2---2---5---7---|2---3---2---2---|
E|0---0---3---5---|0-----------0---|

e|----------------|----------------|
B|----------------|----------------|
G|----------------|5---4---2-------|
D|2---5---7---7---|5---4---2---2---|
A|2---5---7---7---|3---2---0---2---|
E|0---3---5---5---|------------0---|`,
  },
  {
    id: 'demo-pop-chords',
    label: 'ChordPro · C-G-Am-F 流行和弦',
    fileName: 'pop-progression.cho',
    format: 'chordpro',
    description: '92 BPM · 4/4 · 含段落标记与常用开放和弦指法',
    content: `{title: Sunset 1-5-6-4 Progression}
{artist: FretPulse Demo}
{tempo: 92}
{time: 4/4}
{comment: Verse}
| [C] | [G] | [Am] | [F] |
{comment: Chorus}
| [C] [G] | [Am] [Em] | [F] [C] | [G7] |`,
  },
  {
    id: 'demo-musicxml-tempo',
    label: 'MusicXML · 变速变拍练习曲',
    fileName: 'tempo-shift-etude.xml',
    format: 'musicxml',
    description: '100 → 130 BPM · 4/4 → 3/4 · 验证 AlphaTab 与 TempoMap 精度',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Tempo Shift Etude</work-title></work>
  <part-list><score-part id="P1"><part-name>Acoustic Guitar</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staff-details>
          <staff-lines>6</staff-lines>
          <staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
          <staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
          <staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
          <staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
          <staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
          <staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning>
        </staff-details>
      </attributes>
      <direction placement="above"><sound tempo="100"/></direction>
      <note><pitch><step>E</step><octave>2</octave></pitch><duration>1</duration><type>quarter</type><notations><technical><string>6</string><fret>0</fret></technical></notations></note>
      <note><pitch><step>A</step><octave>2</octave></pitch><duration>1</duration><type>quarter</type><notations><technical><string>5</string><fret>0</fret></technical></notations></note>
      <note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type><notations><technical><string>4</string><fret>0</fret></technical></notations></note>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type><notations><technical><string>3</string><fret>0</fret></technical></notations></note>
    </measure>
    <measure number="2">
      <attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
      <direction placement="above"><sound tempo="130"/></direction>
      <note><pitch><step>B</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type><notations><technical><string>2</string><fret>0</fret></technical></notations></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notations><technical><string>1</string><fret>0</fret></technical></notations></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notations><technical><string>1</string><fret>3</fret></technical></notations></note>
    </measure>
  </part>
</score-partwise>`,
  },
];
