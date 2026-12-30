import type { PublicMedia } from "@gem/contracts";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { GemThumb } from "@/components/GemThumb";
import { radius, space, theme } from "@/lib/theme";

/** Swipeable photos, then videos. Videos play in the in-app browser. */
export function MediaCarousel({ media }: { media: PublicMedia[] }): React.ReactElement {
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const ready = media.filter((m) => m.status === "ready" && m.url);
  const items = [
    ...ready.filter((m) => m.type === "photo"),
    ...ready.filter((m) => m.type === "video"),
  ];
  if (items.length === 0) return <GemThumb fill radius={radius.xl} diamond={104} />;

  return (
    <View style={styles.fill} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => {
          if (width > 0) setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
        }}
      >
        {items.map((m) => (
          <View key={m.id} style={{ width, height: "100%" }}>
            {m.type === "video" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Play video"
                style={styles.video}
                onPress={() => {
                  if (m.url) void WebBrowser.openBrowserAsync(m.url);
                }}
              >
                <Text style={styles.play}>▶</Text>
                <Text style={styles.label}>Play video</Text>
              </Pressable>
            ) : (
              <GemThumb uri={m.url} fill radius={radius.xl} />
            )}
          </View>
        ))}
      </ScrollView>
      {items.length > 1 ? (
        <View style={styles.counter} pointerEvents="none">
          <Text style={styles.counterText}>
            {Math.min(index + 1, items.length)} / {items.length}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
  video: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm },
  play: { color: theme.brand, fontSize: 48 },
  label: { color: theme.text, fontSize: 14, fontWeight: "700" },
  counter: {
    position: "absolute",
    right: space.md,
    bottom: space.md,
    borderRadius: radius.pill,
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: space.md,
    paddingVertical: 4,
  },
  counterText: { color: "#fff", fontSize: 12, fontWeight: "700" },
});
