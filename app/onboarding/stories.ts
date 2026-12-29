export type StoryVisual = "signal" | "coupons" | "flights" | "cashback" | "services" | "home";

export type StoryDefinition = {
  id: string;
  headline: string;
  body: string;
  artwork: string;
  artworkAlt: string;
  visual: StoryVisual;
};

export type AuthPreviewMode = "login" | "register";

export type AuthPreviewStep = "identifier" | "otp" | "profile" | "complete";

export const stories: StoryDefinition[] = [
  {
    id: "less-spend",
    headline: "Get The Cheapest Data",
    body: "Compare MTN, Airtel, Glo and 9mobile bundles. Pick your plan, pay less and get more data for your money.",
    artwork: "/onboarding/funda-data-lifestyle.webp",
    artworkAlt: "Two friends at a café showing a phone screen, with braids, glasses and a bucket hat",
    visual: "signal",
  },
  {
    id: "coupons",
    headline: "Get 100K Coupon Offers",
    body: "Browse 100,000 coupon offers from your favourite brands. Copy a code and pay less at checkout.",
    artwork: "/onboarding/funda-coupons-lifestyle.webp",
    artworkAlt: "A shopper with braids and sunglasses checking her phone with shopping bags on her arm",
    visual: "coupons",
  },
  {
    id: "flights",
    headline: "Fly Cheap. Compare Flights.",
    body: "Compare local and international fares across airlines. Find the best price for your route and keep more for the trip.",
    artwork: "/onboarding/funda-flights-lifestyle-v2.webp",
    artworkAlt: "Two seated travellers showing a phone screen with a plane flying behind them",
    visual: "flights",
  },
  {
    id: "airtime",
    headline: "Top Up Airtime For Less",
    body: "Recharge MTN, Airtel, Glo or 9mobile at lower prices. Top up your line or send airtime to someone else from one wallet.",
    artwork: "/onboarding/funda-airtime-lifestyle-v2.webp",
    artworkAlt: "A smiling caller seated on a bench, with sunglasses, a chain and a watch",
    visual: "cashback",
  },
  {
    id: "electricity",
    headline: "Pay Less For Electricity",
    body: "Buy prepaid tokens or settle a postpaid bill for less. Pay from your wallet and keep your home powered.",
    artwork: "/onboarding/funda-electricity-lifestyle.webp",
    artworkAlt: "A woman in a coral headwrap paying for electricity on her phone at a lamp-lit table",
    visual: "services",
  },
  {
    id: "tv",
    headline: "Renew Your TV For Less",
    body: "Renew DStv, GOtv or StarTimes from one wallet. Choose your package, pay and get back to your favourite shows.",
    artwork: "/onboarding/funda-tv-lifestyle.webp",
    artworkAlt: "A couple with braids, glasses and watches relaxing on a cyan sofa with a phone and remote",
    visual: "home",
  },
];
