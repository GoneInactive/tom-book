/* The handwriting choices. Shared by the server, the control page and the book.
   scale evens out how large each font looks at the same size. */
(function (fonts) {
  if (typeof module !== 'undefined') module.exports = fonts; else window.FONTS = fonts;
})({
  dancing: { name: 'Flowing script (Dancing Script)', family: 'Dancing Script', file: 'DancingScript.ttf', weight: '500', range: '400 700', scale: 1 },
  caveat: { name: 'Casual handwriting (Caveat)', family: 'Caveat', file: 'Caveat.ttf', weight: '500', range: '400 700', scale: 1.12 },
  kalam: { name: 'Neat handwriting (Kalam)', family: 'Kalam', file: 'Kalam.ttf', weight: '400', range: '400', scale: 0.88 },
  patrickhand: { name: 'Clear print (Patrick Hand)', family: 'Patrick Hand', file: 'PatrickHand.ttf', weight: '400', range: '400', scale: 0.98 },
  imfell: { name: 'Old storybook (IM Fell English)', family: 'IM Fell English', file: 'IMFellEnglish.ttf', weight: '400', range: '400', scale: 0.92 },
  greatvibes: { name: 'Fancy calligraphy (Great Vibes)', family: 'Great Vibes', file: 'GreatVibes.ttf', weight: '400', range: '400', scale: 1.22 },
});
