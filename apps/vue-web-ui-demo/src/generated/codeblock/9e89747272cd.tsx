export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-tooltip content="无延迟立即出现" show-delay={0} hide-delay={0}>
        <web-ui-button variant="secondary">立即提示</web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="禁用时不会显示" disabled>
        <web-ui-button variant="secondary">已禁用提示</web-ui-button>
      </web-ui-tooltip>
    </div>
  )
}
