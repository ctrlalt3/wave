// Aviso visible cuando el servidor va por http. main solo lo acepta en este Mac o en la red local (library.cjs serverURL).
function showServerSecurity(url) {
  const plain = /^http:/i.test(url || '');
  $('server-insecure').hidden = !plain;
  return plain;
}
