// Las firmas ad hoc llevan como requisito designado el hash del código (cdhash), que cambia en cada compilación:
// el llavero deja de reconocer la app y vuelve a pedir la contraseña del Mac. Se vuelve a firmar solo el
// ejecutable principal con un requisito fijo por identificador, que no cambia entre compilaciones.
const {spawnSync} = require('node:child_process');
const path = require('node:path');
exports.default = async function (context) {
  if (context.electronPlatformName !== 'darwin') return;
  const bundle = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  const id = context.packager.appInfo.id;
  const entitlements = path.join(__dirname, '../build/entitlements.mac.plist');
  const result = spawnSync('/usr/bin/codesign', ['--force', '--sign', '-', '--options', 'runtime', '--entitlements', entitlements, '-r=designated => identifier "' + id + '"', bundle], {stdio: 'inherit'});
  if (result.status !== 0) throw new Error('No se pudo fijar la firma de ' + bundle);
};
