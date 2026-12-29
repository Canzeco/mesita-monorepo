// THE MAP (MESITA-8138): the phone's is react-native-maps; a browser draws
// maps.web.tsx in its place. Screens import the map from here, never from the
// package, so one screen file serves both.
export { default, Marker, PROVIDER_GOOGLE } from "react-native-maps";
