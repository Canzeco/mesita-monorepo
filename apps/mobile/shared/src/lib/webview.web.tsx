import { createElement } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { StyleSheet } from "react-native";

// THE BROWSER'S WEBVIEW (MESITA-8138): a frame. It takes the few props the
// app passes to react-native-webview and ignores the phone-only ones.

type Props = { source: { uri: string }; style?: StyleProp<ViewStyle>; onLoadEnd?: () => void; onError?: () => void };

export function WebView({ source, style, onLoadEnd, onError }: Props) {
  return createElement("iframe", {
    src: source.uri,
    onLoad: onLoadEnd,
    onError,
    style: { border: 0, width: "100%", height: "100%", ...(StyleSheet.flatten(style) as object) },
  });
}
