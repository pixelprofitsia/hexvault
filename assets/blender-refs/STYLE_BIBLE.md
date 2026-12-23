# HEXVAULT — Stylized Faceted Low-Poly 3D × *Across the Spider-Verse* Art Bible

## 1. Visual Synthesis (User Style References + *Spider-Verse* Pipeline)
Our art direction splits cleanly into **two coordinated layers** (mirroring Sony Pictures Imageworks' Mari → Katana → Nuke workflow):

### Layer A — Clean Stylized Faceted Low-Poly 3D Models & Turnarounds (Blender Source Assets)
Anchored directly to the 4 reference turnarounds saved in `assets/blender-refs/style-references/`:
- **Geometry:** Clean, deliberate **stylized low-poly faceted 3D topology** — visible crisp planar triangles/quads across armor plates, cloth folds, boots, hair clumps, and chiseled facial planes (zero muddy high-poly noise, zero harsh 2D black outlines painted onto the albedo!).
- **Materials & Lighting (Turnaround Sheets):** Soft matte sculpted 3D render shading (subtle roughness `0.65–0.85`, satin-matte metallic armor facets), crisp color blocking, soft diffused overhead studio lighting on a clean neutral cool light-grey background (`#E4E8ED`).
- **Turnaround Layout:** Exact **16:9 3-view orthographic sheet (`FRONT | RIGHT SIDE PROFILE | BACK`)** in **Neutral A-Pose** (arms angled ~35° away from torso, empty hands, straight standing legs, horizontal crown-to-sole alignment) — directly matching `ref_style_01`–`04` and ideal for both Blender manual modeling (`Numpad 1 / 3 / Ctrl+1`) and 3D AI reconstruction.

### Layer B — Real-Time *Across the Spider-Verse* Shader & Motion Layer (Three.js Runtime)
Rather than baking flat 2D comic lines into textures, Three.js applies dynamic printmaking & graphic-novel timing on top of our clean faceted 3D meshes:
1. **Light-Reactive Halftone & Cross-Hatching:** Screen-space / triplanar Ben-Day halftone dots in mid-shadow transitions and crisp graphic cross-hatching strictly inside deep shadow bands, driven dynamically by light direction & surface normals.
2. **Stepped Timing ("On Twos" & "On Ones"):** Characters and undead animate with punchy quantized **12 FPS ("on twos")** walk/idle poses that snap into fluid **24 FPS ("on ones")** during dashes, crits, and impacts—never floaty linear CG tweening.
3. **Motion Without Blur & Print Imperfections:** Zero standard CG motion blur; instead use geometric 3D **smear frames**, sharp **ink streaks**, and brief **CMYK offset misregistration** (cyan/magenta/yellow print shifts) on heavy crits, dashes, and Boss slams.
4. **Per-Faction Visual Rulebook:**
   - **White Order Heroes (Knight, Archer, Warhorse):** Crisp ivory-white faceted armor plates (White Plate Knight visor slit is pure matte dark black — NO glowing eyes), warm gold & emerald-cyan accents, clean studio highlights, bold graphic smear arcs.
   - **Undead Horde & Lord Frankenstein:** Grittier cross-hatched dark shadows, muted olive/slate/burnt-orange/crimson low-poly forms, sharp neon-green/magenta/amber emissive weakpoints & fissures.

## 2. Reference Asset Locations
- Uploaded User Style Examples: `assets/blender-refs/style-references/` (`ref_style_01_jacket_girl.jpg` .. `ref_style_04_hoodie_boy.jpg`)
- Faceted Low-Poly 3D Turnarounds (Target Output): `assets/blender-refs-lowpoly/sheets/` & `views/`
- Earlier 2D Comic Ink Turnarounds (Preserved): `assets/blender-refs/sheets/` & `views/`
