import { Image } from "expo-image";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { radius, space, theme } from "@/lib/theme";
import type { VisualMediaType } from "@/lib/upload";

export interface MediaTile {
  key: string;
  type: VisualMediaType;
  uri: string;
}

/** Row of photo/video thumbnails with optional remove and add controls. */
export function MediaTiles({
  items,
  onRemove,
  onAdd,
  disabled = false,
}: {
  items: MediaTile[];
  onRemove?: (key: string) => void;
  onAdd?: () => void;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.sm }}>
      <View style={styles.row}>
        {items.map((item) => (
          <View key={item.key} style={styles.tile}>
            {item.type === "video" ? (
              <View style={styles.video}>
                <Text style={styles.play}>▶</Text>
                <Text style={styles.label}>Video</Text>
              </View>
            ) : (
              <Image source={{ uri: item.uri }} style={styles.image} contentFit="cover" />
            )}
            {onRemove ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.type}`}
                style={styles.remove}
                onPress={() => onRemove(item.key)}
                disabled={disabled}
                hitSlop={8}
              >
                <Text style={styles.removeText}>×</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
        {onAdd ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add photos or videos"
            style={[styles.tile, styles.add]}
            onPress={onAdd}
            disabled={disabled}
          >
            <Text style={styles.play}>＋</Text>
            <Text style={styles.label}>Add</Text>
          </Pressable>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm, paddingBottom: space.sm },
  tile: {
    width: 84,
    height: 84,
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: theme.bgElev,
  },
  image: { width: "100%", height: "100%" },
  video: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2 },
  play: { color: theme.brand, fontSize: 22, fontWeight: "800" },
  label: { color: theme.muted, fontSize: 12 },
  remove: {
    position: "absolute",
    top: 3,
    right: 3,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  removeText: { color: "#fff", fontSize: 16, fontWeight: "800", lineHeight: 18 },
  add: {
    borderWidth: 1,
    borderColor: theme.cardBorder,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
});
