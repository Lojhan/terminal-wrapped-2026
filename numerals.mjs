// Fixed-width masks: each mark becomes one terminal cell.
const glyphs = {
  0: ['###', '# #', '# #', '# #', '###'],
  1: [' # ', '## ', ' # ', ' # ', '###'],
  2: ['###', '  #', '###', '#  ', '###'],
  3: ['###', '  #', ' ##', '  #', '###'],
  4: ['# #', '# #', '###', '  #', '  #'],
  5: ['###', '#  ', '###', '  #', '###'],
  6: ['###', '#  ', '###', '# #', '###'],
  7: ['###', '  #', '  #', ' # ', ' # '],
  8: ['###', '# #', '###', '# #', '###'],
  9: ['###', '# #', '###', '  #', '###'],
  ',': [' ', ' ', ' ', '#', '#'],
};

export function numberArt(value, maxWidth) {
  if (!(Number.isInteger(value) || typeof value === 'bigint') || value < 0) return [];
  const digits = [...(value || 0).toLocaleString('en-US')];
  const width = digits.reduce((sum, char) => sum + glyphs[char][0].length, digits.length - 1);
  if (!(width <= maxWidth)) return [];
  return glyphs[0].map((_, row) =>
    digits.map(char => glyphs[char][row]).join(' ').replaceAll('#', '█'));
}
