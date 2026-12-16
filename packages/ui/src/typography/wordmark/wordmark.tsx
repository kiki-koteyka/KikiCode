import { createUniqueId, type ComponentProps } from "solid-js"

// KIKICODE wordmark, eight letters in the OpenCode geometric pixel typeface
// scaled onto the 720x129 canvas (24x30 letter cell, 30 unit pitch, 42 high).
const LETTERS = [
  "M18.4615 110.5714H0V18.4286H18.4615V110.5714ZM73.8462 36.8571H55.3846V18.4286H73.8462V36.8571ZM73.8462 55.2857H36.9231V36.8571H73.8462V55.2857ZM55.3846 73.7143H18.4615V55.2857H55.3846V73.7143ZM73.8462 92.1429H36.9231V73.7143H73.8462V92.1429ZM73.8462 110.5714H55.3846V92.1429H73.8462V110.5714Z",
  "M166.1538 36.8571H92.3077V18.4286H166.1538V36.8571ZM166.1538 110.5714H92.3077V92.1429H166.1538V110.5714ZM147.6923 110.5714H110.7692V18.4286H147.6923V110.5714Z",
  "M203.0769 110.5714H184.6154V18.4286H203.0769V110.5714ZM258.4615 36.8571H240V18.4286H258.4615V36.8571ZM258.4615 55.2857H221.5385V36.8571H258.4615V55.2857ZM240 73.7143H203.0769V55.2857H240V73.7143ZM258.4615 92.1429H221.5385V73.7143H258.4615V92.1429ZM258.4615 110.5714H240V92.1429H258.4615V110.5714Z",
  "M350.7692 36.8571H276.9231V18.4286H350.7692V36.8571ZM350.7692 110.5714H276.9231V92.1429H350.7692V110.5714ZM332.3077 110.5714H295.3846V18.4286H332.3077V110.5714Z",
  "M443.0769 36.8571H369.2308V18.4286H443.0769V36.8571ZM387.6923 110.5714H369.2308V18.4286H387.6923V110.5714ZM443.0769 110.5714H369.2308V92.1429H443.0769V110.5714Z",
  "M516.9231 36.8571H480V92.1429H516.9231V36.8571ZM535.3846 110.5714H461.5385V18.4286H535.3846V110.5714Z",
  "M553.8462 18.4286L609.2308 18.4286L609.2308 36.8571L627.6923 36.8571L627.6923 92.1429L609.2308 92.1429L609.2308 110.5714L553.8462 110.5714ZM609.2308 36.8571H572.3077V92.1429H609.2308V36.8571Z",
  "M720 36.8571H646.1538V18.4286H720V36.8571ZM664.6154 110.5714H646.1538V18.4286H664.6154V110.5714ZM720 55.2857H701.5385V36.8571H720V55.2857ZM720 73.7143H646.1538V55.2857H720V73.7143ZM720 110.5714H646.1538V92.1429H720V110.5714Z",
]

export function Wordmark(
  props: Pick<ComponentProps<"svg">, "class"> & { fade?: boolean; muted?: boolean; outline?: boolean },
) {
  const mask = createUniqueId()
  const maskGradient = createUniqueId()

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 720 129"
      fill="none"
      classList={{
        [props.class ?? ""]: !!props.class,
        "overflow-visible [&_path]:[vector-effect:non-scaling-stroke]": props.outline,
      }}
    >
      <g opacity={props.muted === false ? 1 : 0.6} class="[[data-color-scheme=dark]_&]:opacity-100">
        <g mask={props.fade === false ? undefined : `url(#${mask})`}>
          <g
            opacity={props.muted === false ? 1 : 0.16 * 0.7}
            fill={props.outline ? "none" : "currentColor"}
            stroke={props.outline ? "currentColor" : undefined}
            stroke-width={props.outline ? 1 : undefined}
          >
            {LETTERS.map((d) => (
              <path pathLength={props.outline ? 1 : undefined} d={d} />
            ))}
          </g>
        </g>
      </g>
      <defs>
        <mask id={mask} style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="129">
          <rect width="720" height="129" fill={`url(#${maskGradient})`} />
        </mask>
        <linearGradient id={maskGradient} x1="360" y1="68" x2="360" y2="129" gradientUnits="userSpaceOnUse">
          <stop stop-color="white" stop-opacity="0.7" />
          <stop offset="1" stop-color="white" stop-opacity="0" />
        </linearGradient>
      </defs>
    </svg>
  )
}
