---
'@greypan/interweave': minor
---

Rework the star map (`星图`) with hierarchical multi-star systems and LCA-anchored shared planets:

- Replace force-directed star clusters with a deterministic balanced binary hierarchy: sibling subtrees orbit their mass-weighted barycenter at a shared angular velocity, producing compact tidal clusters instead of sponge-like scatters while keeping the 1x–20x planet orbital speed spread.
- Anchor P-type (circumbinary/shared) planets at the lowest common ancestor node of their tags and S-type planets at their host star, with parent-before-child recursive evaluation, ancestor-chain pause propagation, and phase-continuous topology transitions.
- Optimize the 10k-body path: pooled kinematics buffers, batched star/planet draw calls at macro/micro LOD, screen-space grid label collision with cached text measurement, dynamic AABB tree for comet clearance, and linearized high-fan-in tag co-occurrence edges.
