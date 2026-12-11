#!/bin/zsh
# Antes de instalar Wave (ios|desktop): nada de lo instalado antes ni de otra rama local puede faltar en HEAD.
#   scripts/install-guard.sh check ios     → falla si falta algo
#   scripts/install-guard.sh mark ios      → tras instalar, apunta lo instalado (refs/installed/ios)
set -u
cmd=${1:-}; platform=${2:-}
[[ "$cmd" == (check|mark) && "$platform" == (ios|desktop) ]] || { echo "uso: $0 check|mark ios|desktop" >&2; exit 2; }
cd "$(git rev-parse --show-toplevel)" || exit 2
ref=refs/installed/$platform
if [[ $cmd == mark ]]; then git update-ref $ref HEAD && echo "$platform instalado: $(git rev-parse --short HEAD)"; exit 0; fi
fail=0
if git rev-parse -q --verify $ref >/dev/null; then
  n=$(git rev-list --count HEAD..$ref)
  if (( n > 0 )); then echo "✗ HEAD no contiene lo último instalado en $platform ($(git rev-parse --short $ref)): faltan $n commits"; git log --oneline --no-merges HEAD..$ref | head -10; fail=1; fi
fi
# Ramas locales de trabajo (no astral/*, que siguen su propio ciclo) con commits que HEAD no tiene.
for b in $(git for-each-ref --format='%(refname:short)' refs/heads | grep -v '^astral/'); do
  n=$(git rev-list --count HEAD..$b)
  (( n > 0 )) && { echo "✗ la rama $b tiene $n commits que HEAD no tiene"; fail=1; }
done
(( fail )) && { echo "No instales: fusiona primero lo que falta."; exit 1; }
echo "✓ $platform: HEAD contiene todo lo instalado y todas las ramas locales"
