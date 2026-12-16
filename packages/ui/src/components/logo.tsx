import { type ComponentProps } from "solid-js"

// KikiCode brand marks drawn in the OpenCode geometric pixel typeface
// (24x30 letter cells, 6 unit strokes, 30 unit pitch). "KIKICODE" is eight
// letters, so the wordmark keeps the same 234x42 grid as the original.
const KIKI = [
  "M6 36H0V6H6V36ZM24 12H18V6H24V12ZM24 18H12V12H24V18ZM18 24H6V18H18V24ZM24 30H12V24H24V30ZM24 36H18V30H24V36Z",
  "M54 12H30V6H54V12ZM54 36H30V30H54V36ZM48 36H36V6H48V36Z",
  "M66 36H60V6H66V36ZM84 12H78V6H84V12ZM84 18H72V12H84V18ZM78 24H66V18H78V24ZM84 30H72V24H84V30ZM84 36H78V30H84V36Z",
  "M114 12H90V6H114V12ZM114 36H90V30H114V36ZM108 36H96V6H108V36Z",
]

const CODE = [
  "M144 12H120V6H144V12ZM126 36H120V6H126V36ZM144 36H120V30H144V36Z",
  "M168 12H156V30H168V12ZM174 36H150V6H174V36Z",
  "M180 6L198 6L198 12L204 12L204 30L198 30L198 36L180 36ZM198 12H186V30H198V12Z",
  "M234 12H210V6H234V12ZM216 36H210V6H216V36ZM234 18H228V12H234V18ZM234 24H210V18H234V24ZM234 36H210V30H234V36Z",
]

const WEAK =
  "M24 24H18V18H24V24ZM12 30H6V24H12V30ZM18 36H6V30H18V36ZM36 30H30V18H36V30ZM54 30H48V18H54V30ZM84 24H78V18H84V24ZM72 30H66V24H72V30ZM78 36H66V30H78V36ZM96 30H90V18H96V30ZM114 30H108V18H114V30ZM144 30H126V18H144V30ZM168 30H156V18H168V30ZM198 30H186V18H198V30ZM234 30H216V24H234V30Z"

// B2 "Grid" mark: the white K cells from the 4x5 app icon, scaled to the 4x5 mark grid.
const MARK_PATH = "M0 0H4V8H8V4H12V0H16V8H12V12H16V20H12V16H8V12H4V20H0Z"

const SPLASH_PATH = "M0 0H20V40H40V20H60V0H80V40H60V60H80V100H60V80H40V60H20V100H0Z"

export const Mark = (props: { class?: string }) => {
  return (
    <svg
      data-component="logo-mark"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 16 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path data-slot="logo-logo-mark-k" d={MARK_PATH} fill="var(--icon-strong-base)" />
      <rect x="4" y="4" width="4" height="4" data-slot="logo-logo-mark-weak" fill="var(--icon-weak-base)" />
      <rect x="4" y="12" width="4" height="4" data-slot="logo-logo-mark-weak" fill="var(--icon-weak-base)" />
    </svg>
  )
}

export const Splash = (props: Pick<ComponentProps<"svg">, "ref" | "class">) => {
  return (
    <svg
      ref={props.ref}
      data-component="logo-splash"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 80 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path data-slot="logo-splash-k" d={SPLASH_PATH} fill="var(--icon-strong-base)" />
      <rect x="20" y="20" width="20" height="20" data-slot="logo-splash-weak" fill="var(--icon-weak-base)" />
      <rect x="20" y="60" width="20" height="20" data-slot="logo-splash-weak" fill="var(--icon-weak-base)" />
    </svg>
  )
}

export const Logo = (props: { class?: string }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 234 42"
      fill="none"
      classList={{ [props.class ?? ""]: !!props.class }}
    >
      <g>
        {KIKI.map((d) => (
          <path d={d} fill="var(--icon-base)" />
        ))}
        <path d={WEAK} fill="var(--icon-weak-base)" />
        {CODE.map((d) => (
          <path d={d} fill="var(--icon-strong-base)" />
        ))}
      </g>
    </svg>
  )
}
