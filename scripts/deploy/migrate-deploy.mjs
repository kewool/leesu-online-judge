import { execFileSync } from 'node:child_process'

const allowContract = hasFlag('--allow-contract')

run(process.execPath, [
  'scripts/deploy/check-migration-safety.mjs',
  ...(allowContract ? ['--allow-contract'] : []),
])
run(resolveNpx(), ['prisma', 'migrate', 'deploy', '--schema', 'prisma/main/schema.prisma'])
run(resolveNpx(), ['prisma', 'migrate', 'deploy', '--schema', 'prisma/judge/schema.prisma'])

function hasFlag(flag) {
  if (process.argv.includes(flag)) {
    return true
  }

  const npmConfigKey = `npm_config_${flag.replace(/^-+/, '').replace(/-/g, '_')}`
  const npmConfigValue = process.env[npmConfigKey]
  if (npmConfigValue === undefined) {
    return false
  }

  return !['', '0', 'false', 'no'].includes(String(npmConfigValue).toLowerCase())
}

function resolveNpx() {
  return process.platform === 'win32' ? 'npx.cmd' : 'npx'
}

function run(command, args) {
  execFileSync(command, args, {
    stdio: 'inherit',
    env: {
      ...process.env,
      PRISMA_HIDE_UPDATE_MESSAGE: '1',
    },
  })
}
