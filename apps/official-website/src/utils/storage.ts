import { defineLocal } from '@greypan/browser-kit'

export const SITE_STORAGE_NAMESPACE = 'official-website'

export const siteStorage = defineLocal(SITE_STORAGE_NAMESPACE)
