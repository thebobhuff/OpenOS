#!/bin/sh
set -eu

sdk_commit=1ed2f5a2947c51bb40540c769efc6a43d0131081
sdk_env="${GALAXY_MUSE_VENV:-${XDG_DATA_HOME:-$HOME/.local/share}/galaxy-os/muse-sdk}"
if ! command -v uv >/dev/null 2>&1; then
    PATH="$HOME/.local/bin:$PATH"
fi

if [ ! -x "$sdk_env/bin/python" ]; then
    uv venv --python python3 "$sdk_env"
fi
uv pip install --python "$sdk_env/bin/python" \
    "git+https://github.com/facebookincubator/muse-gadget-sdk.git@$sdk_commit#subdirectory=linux"
"$sdk_env/bin/musegadget" send-user-msg --help >/dev/null
printf 'Muse SDK CLI ready at %s\n' "$sdk_env/bin/musegadget"
