// STRIPE'S OWN SDK (MESITA-8138): the phone's is @stripe/stripe-react-native;
// a browser gets stripe-sdk.web.ts, the same names over Stripe.js. Every file
// imports Stripe from here, never from the package.
export * from "@stripe/stripe-react-native";
