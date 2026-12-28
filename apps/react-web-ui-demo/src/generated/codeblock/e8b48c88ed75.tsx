export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-6">
      <web-ui-radio-group direction="horizontal" value="s">
        <web-ui-radio value="s">Small</web-ui-radio>
        <web-ui-radio value="m">Medium</web-ui-radio>
        <web-ui-radio value="l">Large</web-ui-radio>
      </web-ui-radio-group>

      <web-ui-radio-group direction="horizontal" className="[--wui-radio-group-horizontal-gap:24px]" value="s">
        <web-ui-radio value="s">Small</web-ui-radio>
        <web-ui-radio value="m">Medium</web-ui-radio>
        <web-ui-radio value="l">Large</web-ui-radio>
      </web-ui-radio-group>
    </div>
  )
}
