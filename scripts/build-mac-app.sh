#!/bin/bash
# Builds and installs Bang On Studio.app (Apple Silicon / Intel macOS native Electron desktop app)
# Uses fast APFS staging under ~/.bangon-postprod-runtime/desktop-build to stay fast even when the repo is on exFAT.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BUILD_ROOT="$HOME/.bangon-postprod-runtime/desktop-build"
STAGE_DIR="$BUILD_ROOT/stage"
OUT_DIR="$BUILD_ROOT/out"
ARCH="$(uname -m)"
if [ "$ARCH" = "arm64" ]; then
  ELECTRON_ARCH="arm64"
else
  ELECTRON_ARCH="x64"
fi

echo "==> 1/4 Building Bang On Studio web frontend..."
cd "$REPO_DIR"
npm run build:web

echo "==> 2/4 Ensuring Electron & @electron/packager on APFS ($BUILD_ROOT)..."
mkdir -p "$BUILD_ROOT"
cd "$BUILD_ROOT"
if [ ! -f package.json ]; then
  npm init -y >/dev/null
fi
if [ ! -x "$BUILD_ROOT/node_modules/.bin/electron-packager" ]; then
  npm install --no-audit --no-fund electron @electron/packager
fi
ELECTRON_VER="$("$BUILD_ROOT/node_modules/.bin/electron" --version | sed 's/^v//')"
echo "    Using Electron v$ELECTRON_VER ($ELECTRON_ARCH)"

echo "==> 3/4 Staging desktop shell & packaging Bang On Studio.app..."
rm -rf "$STAGE_DIR" "$OUT_DIR"
mkdir -p "$STAGE_DIR/assets"
cp "$REPO_DIR/apps/desktop/package.json" "$STAGE_DIR/"
cp "$REPO_DIR/apps/desktop/main.mjs" "$STAGE_DIR/"
cp "$REPO_DIR/apps/desktop/preload.cjs" "$STAGE_DIR/"
cp "$REPO_DIR/apps/desktop/splash.html" "$STAGE_DIR/"
cp "$REPO_DIR/apps/desktop/settings.html" "$STAGE_DIR/"
cp "$REPO_DIR/apps/desktop/assets/icon.png" "$STAGE_DIR/assets/"
cp "$REPO_DIR/apps/desktop/assets/icon.icns" "$STAGE_DIR/assets/"

"$BUILD_ROOT/node_modules/.bin/electron-packager" "$STAGE_DIR" "Bang On Studio" \
  --platform=darwin \
  --arch="$ELECTRON_ARCH" \
  --electron-version="$ELECTRON_VER" \
  --icon="$STAGE_DIR/assets/icon.icns" \
  --app-bundle-id="com.bangon.studio" \
  --app-category-type="public.app-category.video" \
  --out="$OUT_DIR" \
  --overwrite

BUILT_APP="$OUT_DIR/Bang On Studio-darwin-$ELECTRON_ARCH/Bang On Studio.app"
if [ ! -d "$BUILT_APP" ]; then
  echo "ERROR: Expected built bundle at $BUILT_APP" >&2
  exit 1
fi

# Strip quarantine & ad-hoc sign for clean Apple Silicon macOS launch
xattr -cr "$BUILT_APP" 2>/dev/null || true
codesign --force --deep --sign - "$BUILT_APP" >/dev/null 2>&1 || true

echo "==> 4/4 Installing Bang On Studio.app..."
INSTALL_TARGET="/Applications/Bang On Studio.app"
if [ -w "/Applications" ]; then
  rm -rf "$INSTALL_TARGET"
  ditto "$BUILT_APP" "$INSTALL_TARGET"
  xattr -cr "$INSTALL_TARGET" 2>/dev/null || true
else
  mkdir -p "$HOME/Applications"
  INSTALL_TARGET="$HOME/Applications/Bang On Studio.app"
  rm -rf "$INSTALL_TARGET"
  ditto "$BUILT_APP" "$INSTALL_TARGET"
  xattr -cr "$INSTALL_TARGET" 2>/dev/null || true
fi

# Refresh macOS LaunchServices icon registration so Spotlight & Finder immediately show the Bang On icon
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$INSTALL_TARGET" 2>/dev/null || true

echo ""
echo "✅ Installed: $INSTALL_TARGET"
echo "   Double-click it in Applications (or drag it onto your Dock) to launch Bang On Studio!"
