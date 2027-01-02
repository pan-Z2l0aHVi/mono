export default function Demo() {
  return (
    <>
      <web-ui-badge
        count={8}
        style={{ '--wui-badge-size': '24px', '--wui-badge-font-size': '14px', '--wui-badge-font-scale': '1' }}
      >
        <web-ui-button>Messages</web-ui-button>
      </web-ui-badge>
      <web-ui-badge dot style={{ '--wui-badge-dot-size': '12px' }}>
        <web-ui-button>Alerts</web-ui-button>
      </web-ui-badge>
    </>
  )
}
