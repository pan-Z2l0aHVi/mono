---
'@greypan/web-ui': patch
---

Consolidate form association into a single `FormAssociationController` backed by a module-private `WeakMap`, add `setFieldVariant` and `LabelledbyController`, remove redundant `sync()` calls in `radio-group` and `segmented`, and extract `radio-group`'s availability observer into a sibling module.
