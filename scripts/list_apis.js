const fs = require('fs');
const code = fs.readFileSync('app/page.tsx', 'utf8');
const matches = [...code.matchAll(/fetch\([`'"](\/api\/[^`'"?]+)/g)].map(m => m[1]);
console.log(JSON.stringify([...new Set(matches)], null, 2));
