import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Skeleton } from "@/components/skeleton";
import { colors, radius, space, type as textRoles } from "@/theme";

/** The facts' usual widths (category · price · hours · zone · distance)
 *  and the tags' (skeleton.tsx: w-36 w-20 w-32 w-24 w-16; w-20 w-24 w-16 w-28). */
export const BONE_FACTS = [144, 80, 128, 96, 64];
export const BONE_TAGS = [80, 96, 64, 112];

/** A Box while it loads: the 16pt title bone on its 24pt line, and at the
 *  far end Location's 12pt distance bone. */
export function BoneCard({ title, meta = false, children }: { title: number; meta?: boolean; children: ReactNode }) {
  return (
    <View style={styles.boneCard}>
      <View style={styles.boneHead}>
        <Skeleton style={[styles.boneHeadTitle, { width: title }]} />
        {meta ? <Skeleton style={styles.boneMeta} /> : null}
      </View>
      {children}
    </View>
  );
}

/** Lines of prose not yet here: a 12pt bar on each of the prose's lines. */
export function BoneLines({ widths }: { widths: `${number}%`[] }) {
  return (
    <View>
      {widths.map((width, i) => (
        <View key={i} style={styles.boneLine}>
          <Skeleton style={[styles.boneBar, { width }]} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  boneCard: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, padding: space.lg, gap: space.md },
  boneHead: { height: 24, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  boneHeadTitle: { height: 16 },
  boneMeta: { width: 40, height: 12 },
  boneLine: { height: textRoles.prose.lineHeight, justifyContent: "center" },
  boneBar: { height: 12 },
});
