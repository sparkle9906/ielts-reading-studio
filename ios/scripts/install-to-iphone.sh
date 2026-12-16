#!/bin/zsh
set -euo pipefail

IOS_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="$IOS_DIR/IELTSReading.xcodeproj"
SCHEME="IELTSReading"
BUNDLE_ID="com.brian.ieltsreading"
XCODE_UDID="${1:-00008140-0019244C2893C01C}"
COREDEVICE_ID="${2:-C6A9F33D-3CA8-5355-B9A9-ED728B83C14A}"

if [[ ! -d "$PROJECT" ]]; then
  echo "Generating Xcode project..."
  (cd "$IOS_DIR" && xcodegen generate)
fi

DERIVED="$IOS_DIR/.build-device"

echo "Building Release for iPhone ($XCODE_UDID)..."
xcodebuild \
  -project "$PROJECT" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination "platform=iOS,id=$XCODE_UDID" \
  -derivedDataPath "$DERIVED" \
  -allowProvisioningUpdates \
  build

APP_PATH="$DERIVED/Build/Products/Release-iphoneos/IELTSReading.app"
if [[ ! -d "$APP_PATH" ]]; then
  echo "Error: Built app not found at $APP_PATH"
  exit 1
fi

echo "Installing to iPhone ($COREDEVICE_ID)..."
xcrun devicectl device install app --device "$COREDEVICE_ID" "$APP_PATH"

echo "Launching $BUNDLE_ID..."
xcrun devicectl device process launch --device "$COREDEVICE_ID" "$BUNDLE_ID" || true
echo "Done!"
