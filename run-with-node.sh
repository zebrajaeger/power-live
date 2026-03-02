#!/bin/sh
# Ensures local Node from .node/ is used for scripts
export PATH="$PWD/.node/bin:$PATH"
exec "$@"
