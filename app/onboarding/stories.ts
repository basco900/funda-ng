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
    headline: "Cheaper Data Across Every Network",
    body: "MTN, Airtel, Glo or 9mobile—compare bundle prices and validity, then buy the plan that gives you more for your budget.",
    artwork: "/onboarding/funda-data-editorial.webp",
    artworkAlt: "Two friends laughing together while sharing a phone",
    visual: "signal",
  },
  {
    id: "coupons",
    headline: "Pay Less With Brand Coupons",
    body: "Search your favourite brands for promo codes, student discounts and offers. Copy a code and use it at checkout.",
    artwork: "/onboarding/funda-coupons-editorial.webp",
    artworkAlt: "A shopper finding a coupon on her phone with her shopping bags nearby",
    visual: "coupons",
  },
  {
    id: "flights",
    headline: "Compare Flights In One Place",
    body: "Coming soon: compare local and international fares across airlines. See your options together before choosing your flight.",
    artwork: "/onboarding/funda-flights-editorial.webp",
    artworkAlt: "Two travellers celebrating a flight choice on a phone beside their suitcase",
    visual: "flights",
  },
  {
    id: "airtime",
    headline: "Send Airtime Across Every Network",
    body: "Recharge MTN, Airtel, Glo and 9mobile from one balance. Top up your own line or send airtime to someone else.",
    artwork: "/onboarding/funda-airtime-editorial.webp",
    artworkAlt: "A man enjoying a lively phone call",
    visual: "cashback",
  },
  {
    id: "electricity",
    headline: "Electricity Tokens Without The Trip",
    body: "Buy prepaid meter tokens or pay a postpaid bill online. Your electricity payments, handled from the wallet you already use.",
    artwork: "/onboarding/funda-electricity-editorial.webp",
    artworkAlt: "A woman paying for electricity on her phone beside a meter",
    visual: "services",
  },
  {
    id: "tv",
    headline: "Every TV Renewal, One Wallet",
    body: "Choose your DStv, GOtv or StarTimes package and pay from your Funda balance. One place to handle every renewal.",
    artwork: "/onboarding/funda-tv-editorial.webp",
    artworkAlt: "A couple relaxing and laughing together with a phone and TV remote",
    visual: "home",
  },
];
