import { MetaComp } from '@/components/meta'
import changelogMeta from '@/generated/CHANGELOG.meta'

export function Changelog() {
  return (
    <section className="mdm-markdown flex flex-col gap-4 [&>*]:my-0">
      <h1 className="mdm-heading">更新日志</h1>
      <MetaComp nodes={changelogMeta} preview={false} />
    </section>
  )
}
