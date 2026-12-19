import { Feather } from "@expo/vector-icons";
import { type BarcodeScanningResult, CameraView, useCameraPermissions } from "expo-camera";
import { useRef } from "react";
import { Linking, Modal, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { makeStyles, useTheme } from "../theme";
import { buzz } from "../ui/haptics";
import { barcodeSearchText, SCANNED_BARCODE_TYPES } from "./scan";

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The text to search Stock with, read from the first usable barcode. */
  onScanned: (text: string) => void;
};

/**
 * Phone plan Phase 3 item 7: a full-screen camera that reads one barcode and closes. Nothing is
 * photographed or saved: the camera's picture stays on the phone and only the number read is
 * used, as a Stock search. Android asks for the camera the first time; the microphone is never
 * asked for.
 */
export function BarcodeScanner({ visible, onClose, onScanned }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  // The camera reports the same code many times a second; only the first one counts.
  const done = useRef(false);

  function handleScan(result: BarcodeScanningResult) {
    if (done.current) return;
    const text = barcodeSearchText(result.data);
    if (!text) return;
    done.current = true;
    buzz("approved");
    onScanned(text);
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      onShow={() => {
        done.current = false;
      }}
    >
      <View style={styles.root}>
        {permission?.granted ? (
          <CameraView
            style={styles.camera}
            facing="back"
            active={visible}
            barcodeScannerSettings={{ barcodeTypes: [...SCANNED_BARCODE_TYPES] }}
            onBarcodeScanned={handleScan}
          />
        ) : (
          <View style={[styles.ask, { paddingTop: insets.top + 72 }]}>
            <Feather name="camera" size={36} color={colors.textMuted} />
            <Text style={styles.askTitle}>Scan a barcode</Text>
            <Text style={styles.askText}>
              PharmaCeylon uses the camera only to read the barcode on a pack. No picture is saved
              or sent.
            </Text>
            {permission && !permission.granted && !permission.canAskAgain ? (
              <Pressable
                accessibilityRole="button"
                style={styles.askButton}
                onPress={() => void Linking.openSettings()}
              >
                <Text style={styles.askButtonText}>Allow the camera in Settings</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                style={styles.askButton}
                onPress={() => void requestPermission()}
              >
                <Text style={styles.askButtonText}>Use the camera</Text>
              </Pressable>
            )}
          </View>
        )}
        {permission?.granted ? (
          <View pointerEvents="none" style={styles.frameWrap}>
            <View style={styles.frame} />
            <Text style={styles.hint}>Hold the barcode inside the box</Text>
          </View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close the scanner"
          hitSlop={12}
          onPress={onClose}
          style={[styles.close, { top: insets.top + 16 }]}
        >
          <Feather name="x" size={24} color="#ffffff" />
        </Pressable>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1, backgroundColor: "#000000" },
  camera: { flex: 1 },
  ask: {
    flex: 1,
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 32,
    backgroundColor: colors.canvas,
  },
  askTitle: { fontSize: 20, fontWeight: "700", color: colors.text },
  askText: { fontSize: 15, lineHeight: 22, color: colors.textMuted, textAlign: "center" },
  askButton: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 24,
    backgroundColor: colors.accent,
  },
  askButtonText: { fontSize: 15, fontWeight: "600", color: colors.accentInk },
  frameWrap: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  frame: {
    width: 260,
    height: 160,
    borderRadius: 16,
    borderWidth: 3,
    borderColor: "#ffffff",
  },
  hint: { fontSize: 15, fontWeight: "600", color: "#ffffff" },
  close: {
    position: "absolute",
    left: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.5)",
  },
}));
