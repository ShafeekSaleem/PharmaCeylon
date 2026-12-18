#!/usr/bin/env bash
# Phone emulator test (Phase 1): starts an Android emulator on the CI machine, gives it a PIN so
# the app lock has something to ask for, installs the test build and runs phone-smoke.yaml with
# Maestro. Screenshots, the Maestro report and the phone's log go to $OUT.
#
#   APK=path/to/app-release.apk OUT=test-results/mobile-e2e bash scripts/mobile-e2e/emulator.sh
set -euo pipefail

: "${APK:?Set APK to the test build}"
OUT="${OUT:-test-results/mobile-e2e}"
API_LEVEL="${API_LEVEL:-34}"
IMAGE="system-images;android-${API_LEVEL};google_apis;x86_64"
PHONE_PIN="${PHONE_PIN:-1111}"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
APK="$(cd "$(dirname "$APK")" && pwd)/$(basename "$APK")"

SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:?No Android SDK on this machine}}"
SDKMANAGER="$SDK/cmdline-tools/latest/bin/sdkmanager"
AVDMANAGER="$SDK/cmdline-tools/latest/bin/avdmanager"
export PATH="$SDK/platform-tools:$SDK/emulator:$PATH"
# Say where the emulator profile lives, so the tool that makes it and the emulator agree.
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"

echo "::group::Emulator image"
yes | "$SDKMANAGER" --licenses >/dev/null || true
"$SDKMANAGER" --install "platform-tools" "emulator" "$IMAGE" | grep -v "^\[" || true
echo no | "$AVDMANAGER" create avd --force -n e2e -k "$IMAGE" -d pixel_6 -p "$ANDROID_AVD_HOME/e2e.avd"
emulator -list-avds
echo "::endgroup::"

echo "::group::Start the emulator"
emulator -accel-check || true
emulator -avd e2e -no-window -noaudio -no-boot-anim -no-snapshot -gpu swiftshader_indirect \
  -memory 4096 -cores 4 -camera-back none -camera-front none >"$OUT/emulator.log" 2>&1 &
EMULATOR=$!
booted=""
for _ in $(seq 1 150); do
  if ! kill -0 "$EMULATOR" 2>/dev/null; then
    echo "::error::The emulator stopped while starting"
    tail -60 "$OUT/emulator.log"
    exit 1
  fi
  if [ "$(timeout 10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then
    booted=1
    break
  fi
  sleep 4
done
if [ -z "$booted" ]; then
  echo "::error::The emulator didn't finish starting in 10 minutes"
  tail -60 "$OUT/emulator.log"
  exit 1
fi
# A just-started emulator is slow, and Android shows "isn't responding" boxes over everything
# (Dec 18 run 4: the home screen's). Hide them and give it a moment to settle.
adb shell settings put global hide_error_dialogs 1 || true
adb shell settings put secure anr_show_background 0 || true
sleep 45
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell input keyevent 82
# A screen lock, so the app's lock can ask for something. A PIN, not a fingerprint: the
# emulator can only touch a fingerprint someone enrolled through the Settings screens.
adb shell locksettings set-pin "$PHONE_PIN"
echo "::endgroup::"

echo "::group::Install the test build"
adb install -r "$APK"
adb shell pm grant com.pharmaceylon.app android.permission.POST_NOTIFICATIONS || true
echo "::endgroup::"

echo "::group::Maestro"
if ! command -v maestro >/dev/null; then
  curl -fsSL -o /tmp/maestro.zip \
    https://github.com/mobile-dev-inc/maestro/releases/latest/download/maestro.zip
  unzip -q -o /tmp/maestro.zip -d "$HOME"
  export PATH="$HOME/maestro/bin:$PATH"
fi
maestro --version
echo "::endgroup::"

adb logcat -c
adb logcat >"$OUT/logcat.txt" 2>&1 &
LOGCAT=$!

status=0
(
  cd "$OUT"
  maestro test "$HERE/phone-smoke.yaml" \
    -e OWNER_EMAIL="${OWNER_EMAIL:-owner@pharmaceylon.demo}" \
    -e OWNER_PASSWORD="${OWNER_PASSWORD:-Owner123!}" \
    -e PHONE_PIN="$PHONE_PIN" \
    --format junit --output "$OUT/report.xml" \
    --debug-output "$OUT/maestro"
) || status=$?

if [ "$status" -ne 0 ]; then
  # Artifacts can be hard to open, so put what the phone showed in the job's own output.
  echo "::group::What the phone showed when the test stopped"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 &&
    adb shell cat /sdcard/ui.xml | grep -o 'text="[^"]*"\|content-desc="[^"]*"\|resource-id="[^"]*"' |
    grep -v '=""' | head -80 || true
  echo "::endgroup::"
  echo "::group::App errors from the phone's log"
  grep -E "AndroidRuntime|ReactNativeJS|FATAL|E/unknown:React" "$OUT/logcat.txt" | tail -80 || true
  echo "::endgroup::"
fi

kill "$LOGCAT" 2>/dev/null || true
adb emu kill >/dev/null 2>&1 || true
exit "$status"
