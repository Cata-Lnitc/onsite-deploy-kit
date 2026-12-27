const code = process.argv[2];
if (!/^[A-Z]{3}-\d{2}$/.test(code)) throw new Error('Expected a demonstration code');
const bars = Array.from({length:36},(_,i) =>
  `<rect x="${24+i*6}" y="50" width="${[2,4,1,3,1][i%5]}" height="54"/>`).join('');
process.stdout.write(`<svg xmlns="http://www.w3.org/2000/svg" width="266" height="152" viewBox="0 0 266 152">
<rect width="266" height="152" fill="#fff"/><g fill="#182b26" font-family="monospace">
<text x="24" y="30" font-size="16">WORKSHOP / PROOF</text>${bars}
<text x="24" y="131" font-size="19">${code}</text></g></svg>`);
