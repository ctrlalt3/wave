// Token de dispositivo del servidor Wave, cifrado con safeStorage (llavero de macOS).
// Va ligado al servidor con el que se dio de alta: no se entrega a otra dirección.
const fs = require('node:fs/promises');
const path = require('node:path');
class DeviceToken {
  constructor({userData, safeStorage}) { this.file = path.join(userData, 'device-token.enc'); this.safeStorage = safeStorage; this.value = null; }
  async load() {
    try { this.value = JSON.parse(this.safeStorage.decryptString(await fs.readFile(this.file))); } catch { this.value = null; }
    return this;
  }
  for(server) { return this.value && this.value.server === server ? this.value.token : null; }
  async save(server, token) {
    if (!this.safeStorage.isEncryptionAvailable()) throw new Error('El llavero de macOS no está disponible para guardar el acceso.');
    const temp = this.file + '.tmp';
    await fs.writeFile(temp, this.safeStorage.encryptString(JSON.stringify({server, token})), {mode: 0o600}); await fs.rename(temp, this.file);
    this.value = {server, token};
  }
  async clear() { this.value = null; await fs.rm(this.file, {force: true}); }
}
module.exports = {DeviceToken};
