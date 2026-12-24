/** General MIDI programs, counted from 1, by the names that scores use. The first match wins. */
const PROGRAMS: readonly (readonly [RegExp, number])[] = [
  [/bass[\s.-]*clarinet|バスクラ/i, 72], [/clarinet|clarinetto|klarinette|クラリネット/i, 72],
  [/english[\s.-]*horn|cor anglais|corno inglese|イングリッシュ/i, 70],
  [/contra[\s-]*bassoon|bassoon|fagott|ファゴット/i, 71], [/oboe|オーボエ/i, 69],
  [/piccolo|ピッコロ/i, 73], [/recorder|リコーダー/i, 75], [/flute|flauto|flöte|フルート/i, 74],
  [/soprano[\s.-]*sax/i, 65], [/tenor[\s.-]*sax/i, 67], [/bari\w*[\s.-]*sax/i, 68], [/sax|サックス/i, 66],
  [/trombone|posaune|トロンボーン/i, 58], [/tuba|チューバ|euphonium|ユーフォニアム/i, 59],
  [/trumpet|tromba|trompete|cornet|flugelhorn|トランペット/i, 57], [/horn|corno|corni|ホルン/i, 61],
  [/timpani|pauken|ティンパニ/i, 48], [/glockenspiel|グロッケン/i, 10], [/vibraphone|ビブラフォン/i, 12],
  [/marimba|マリンバ/i, 13], [/xylophone|シロフォン/i, 14], [/tubular|chimes/i, 15], [/celesta|チェレスタ/i, 9],
  [/harpsichord|cembalo|チェンバロ/i, 7], [/harp|arpa|ハープ/i, 47], [/accordion|アコーディオン/i, 22],
  [/harmonica|ハーモニカ/i, 23], [/organ|オルガン/i, 20], [/synth|シンセ/i, 82],
  [/electric[\s.-]*piano|rhodes|エレピ/i, 5], [/piano|ピアノ/i, 1],
  [/double[\s.-]*bass|contra[\s.-]*bass|kontrabass|string[\s.-]*bass|コントラバス/i, 44],
  [/violoncell|cello|チェロ/i, 43], [/viola|bratsche|ヴィオラ|ビオラ/i, 42], [/violin|violine|ヴァイオリン|バイオリン/i, 41],
  [/strings|ストリングス/i, 49],
  [/soprano|alto|tenor|baritone|voice|vocal|choir|chorus|voz|ボーカル|ヴォーカル|歌/i, 53],
  [/bass|ベース/i, 34], [/ukulele|nylon|classical[\s.-]*guitar/i, 25], [/acoustic[\s.-]*guitar|アコースティック|アコギ/i, 26],
  [/distort|overdrive/i, 30], [/guitar|guitarra|ギター/i, 28], [/banjo/i, 106],
];
const PIANO = 1;

export function programOf(names: readonly string[]): number {
  for (const name of names) {
    const found = PROGRAMS.find(([pattern]) => pattern.test(name));
    if (found) return found[1];
  }
  return PIANO;
}
