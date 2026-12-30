# Funda Site Branding

The selected logo is the modular wordmark with the original narrow stepped f join. It is used as one integrated f + unda wordmark. The brand component uses the generated alpha artwork as a CSS mask to render burgundy in light mode and white in dark mode without changing its silhouette.

## Production Assets

- /public/brand/funda-wordmark.webp: optimized transparent wordmark for site headers.
- /public/brand/funda-mark.webp: transparent standalone f for compact spaces.
- /public/brand/funda-logo.png: PNG logo for external metadata and sharing.
- /public/brand/funda-icon-192.png and funda-icon-512.png: installable app icons.
- /app/favicon.ico, /app/icon.svg and /app/apple-icon.png: browser and Apple icons.

Implementation: components/brand/funda-logo.tsx and lib/brand.ts. Source-image padding is removed at render time using the explicit ink bounds; the image pixels are preserved. Website derivatives are resized and losslessly encoded for delivery.

The unda lettering is generated custom artwork, not an identified font or font file.

## Asset Preparation

Built-in image_gen tool; the selected winner was the reference for all three exports. Site color variants use CSS. No CLI/API generation was used.

## Transparent Wordmark Prompt

Use case: background-extraction. The input is the user's FINAL APPROVED Funda logo. Preserve its exact geometric letterforms, proportions, small corner radii, original narrow stepped connection at the f's top arm, counters, and spacing. Do not repair the stepped join or redesign anything. Flat solid colors and crisp edges, no effects, gradients, shadows, labels or additional text. Create a faithful production export of the complete five-letter wordmark f-u-n-d-a. Remove only the white background, including white letter counters, producing genuine alpha transparency. Keep all lettering deep burgundy #660033. Preserve the original integrated f + unda with no added icon or duplicated f. Use a landscape canvas with minimal uniform transparent padding, the logo nearly filling the width. The exact approved design must remain visually identical.

## Standalone Mark Prompt

Use case: background-extraction, logo-brand. The input is the user's FINAL APPROVED Funda logo. Preserve its exact geometric letterforms, proportions, small corner radii, original narrow stepped connection at the f's top arm, counters, and spacing. Do not repair the stepped join or redesign anything. Flat solid colors and crisp edges, no effects, gradients, shadows, labels or additional text. Extract ONLY the first glyph f from the input, in its existing deep burgundy #660033 color, on genuine alpha transparency. Remove the following four letters unda and the white background. Keep the f's exact original silhouette, including its OFFSET rectangular top arm and the NARROW STEPPED NECK that joins it to the vertical stem. That unusual stepped join is intentional and must remain. Keep its two horizontal arms, original stroke thicknesses and soft tiny corners exactly. One standalone burgundy f monogram on a transparent square canvas with minimal clear space, no extra frame.

## Application Icon Prompt

Use case: logo-brand production export. The input is the user's FINAL APPROVED Funda logo. Preserve its exact geometric letterforms, proportions, small corner radii, original narrow stepped connection at the f's top arm, counters, and spacing. Do not repair the stepped join or redesign anything. Flat solid colors and crisp edges, no effects, gradients, shadows, labels or additional text. Create a square application icon using ONLY the exact first f glyph of the approved logo. Render that exact f silhouette in pure white, centered on a flat uninterrupted deep burgundy #660033 square background. In particular preserve the narrow stepped join and offset top arm; do not turn it into a conventional solid F or Facebook f. The glyph's full height should occupy 60% of the canvas height with balanced optical centering, ample safety padding for rounded OS icon masks. Remove the letters unda. No outer frame, no mockup, no effects.

