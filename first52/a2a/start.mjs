// Entry point for the extracted A2A Starter kit.
try {
  const {main} = await import('./first52/a2a/quickstart.mjs')
  console.log(JSON.stringify(await main(process.argv.slice(2))))
} catch (error) {
  console.error(error?.code === 'ERR_MODULE_NOT_FOUND' ? 'Install packages with npm ci --ignore-scripts. See README.md.' :
    error?.code === 'EEXIST' ? 'File or directory already exists. Inspect the existing receipt. Nothing was overwritten.' :
    'Stopped. Check setup, arguments, network or authorization. Inspect local records before retrying.')
  process.exitCode = 1
}
