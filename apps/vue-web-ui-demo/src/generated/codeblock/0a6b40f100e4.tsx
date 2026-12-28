export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-6">
      <web-ui-radio-group direction="horizontal" value="s">
        <web-ui-radio value="s">小</web-ui-radio>
        <web-ui-radio value="m">中</web-ui-radio>
        <web-ui-radio value="l">大</web-ui-radio>
      </web-ui-radio-group>

      <web-ui-radio-group direction="horizontal" className="[--wui-radio-group-horizontal-gap:24px]" value="s">
        <web-ui-radio value="s">小</web-ui-radio>
        <web-ui-radio value="m">中</web-ui-radio>
        <web-ui-radio value="l">大</web-ui-radio>
      </web-ui-radio-group>
    </div>
  )
}
