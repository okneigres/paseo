# Sourced by the launchers in this folder. A Paseo terminal inherits the daemon's own environment
# (PASEO_HOME, PASEO_LISTEN, terminal tokens, npm_*), which would point a nested dev run at the
# wrong home and port. Drop it, keep everything else.
for name in $(env | cut -d= -f1 | grep -E '^(PASEO|npm|EXPO|ELECTRON)_' || true); do
  unset "$name"
done
