export default function Demo() {
  return (
    <div className="flex w-full flex-col gap-3">
      <web-ui-textarea full variant="glass" placeholder="Glass (default)"></web-ui-textarea>
      <web-ui-textarea full variant="secondary" placeholder="Secondary filled"></web-ui-textarea>
      <web-ui-textarea
        full
        variant="ghost"
        aria-label="Ghost multiline text"
        rows={3}
        value="Ghost borderless form; the outer layer owns the container"
      ></web-ui-textarea>
    </div>
  )
}
