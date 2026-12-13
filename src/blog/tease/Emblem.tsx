/** Compact TEASE emblem on the Blogs index: eight physical atoms leading to a goal state. */
export default function TeaseEmblem() {
  return (
    <div
      className="essay-figure-moves"
      role="img"
      aria-label="Eight physical affordance atoms composed into a multi-step goal on a workbench."
    >
      {Array.from({ length: 8 }, (_, index) => (
        <span
          key={index}
          className="tease-square"
          data-kind={index < 2 ? 'nothing' : index < 7 ? 'step' : 'goal'}
        />
      ))}
    </div>
  )
}
