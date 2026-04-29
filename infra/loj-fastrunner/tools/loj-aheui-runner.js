#!/usr/bin/env node
const fs = require('fs');
const { Aheui } = require('taheui');

function parseArgs(argv) {
  const check = argv.includes('--check');
  const source = argv.filter((arg) => arg !== '--check')[2];
  if (!source) {
    throw new Error('usage: loj-aheui-runner [--check] <source>');
  }
  return { check, source };
}

function createInputReader(input) {
  let charOffset = 0;
  let tokenOffset = 0;

  return {
    integer() {
      const rest = input.slice(tokenOffset);
      const match = rest.match(/^\s*([+-]?\d+)/);
      if (!match) {
        tokenOffset = input.length;
        return -1;
      }
      tokenOffset += match[0].length;
      return Number.parseInt(match[1], 10);
    },
    character() {
      if (charOffset >= input.length) {
        return -1;
      }
      const codePoint = input.codePointAt(charOffset);
      charOffset += codePoint > 0xffff ? 2 : 1;
      return codePoint;
    },
  };
}

async function main() {
  const { check, source } = parseArgs(process.argv);
  const script = fs.readFileSync(source, 'utf8').replace(/^\uFEFF/, '');
  const machine = new Aheui(script);
  if (check) {
    return 0;
  }

  const input = createInputReader(fs.readFileSync(0, 'utf8'));
  machine.setIntegerInput(() => input.integer());
  machine.setCharacterInput(() => input.character());
  machine.on('integer', (value) => process.stdout.write(String(value)));
  machine.on('character', (char) => process.stdout.write(String(char)));
  await machine.run(0);
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    process.stderr.write(`${error && error.stack ? error.stack : error}\n`);
    process.exit(1);
  });
