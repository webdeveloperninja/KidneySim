/**
 * One labelled control in a sim's rail: the value, the slider, its poles, and a
 * line of what dragging it teaches. Every sim's Controls is a list of these.
 */
export interface FieldDef<K extends string> {
  key: K;
  label: string;
  min: number;
  max: number;
  step: number;
  /** left / right pole captions for bipolar sliders */
  poles?: [string, string];
  /** format the live value shown beside the label */
  fmt: (v: number) => string;
  /** what dragging this teaches */
  help: string;
}

export function SliderField<K extends string>({
  field, value, onChange, disabled = false,
}: {
  field: FieldDef<K>;
  value: number;
  onChange: (key: K, value: number) => void;
  /** greyed out while something else has taken the control (a breath-hold, say) */
  disabled?: boolean;
}) {
  return (
    <div className={disabled ? 'ctl is-disabled' : 'ctl'}>
      <label className="ctl-row" htmlFor={field.key}>
        <span className="ctl-label">{field.label}</span>
        <span className="ctl-value">{field.fmt(value)}</span>
      </label>
      <input
        id={field.key}
        className={field.poles ? 'slider bipolar' : 'slider'}
        type="range"
        min={field.min}
        max={field.max}
        step={field.step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(field.key, Number(e.target.value))}
        aria-describedby={`${field.key}-help`}
      />
      {field.poles && (
        <div className="poles" aria-hidden="true">
          <span>{field.poles[0]}</span>
          <span>{field.poles[1]}</span>
        </div>
      )}
      <p className="ctl-help" id={`${field.key}-help`}>{field.help}</p>
    </div>
  );
}
