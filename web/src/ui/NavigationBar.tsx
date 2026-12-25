import type { navigationReadout } from "../editor/selectors";

type NavigationBarProps = {
  readout: ReturnType<typeof navigationReadout>;
};

export function NavigationBar({ readout }: NavigationBarProps) {
  return (
    <nav aria-label="Page navigation" className="navigation">
      <div className="position" title="View centre">
        <span>
          X <b>{readout.x}</b>
        </span>
        <span>
          Y <b>{readout.y}</b>
        </span>
      </div>
      <span className="zoom-value">{readout.percentage}%</span>
    </nav>
  );
}
