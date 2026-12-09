import { Icon } from './Icon.jsx';

export function Btn({ children, onClick, kind = '', type = 'button', ...props }) {
  return <button type={type} className={`btn ${kind}`} onClick={onClick} {...props}>{children}</button>;
}

export function Heading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

export function Metric({ label, value, delta, icon = 'activity', color = 'green' }) {
  return <article className="metric-card"><div className={`metric-icon ${color}`}><Icon name={icon} size={20}/></div><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-delta">{delta}</span></article>;
}

export function Panel({ title, subtitle, action, children, className = '' }) {
  return <section className={`panel ${className}`}><div className="panel-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>{children}</section>;
}

export function Pill({ children, tone = '' }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

export function SimpleTable({ headers, children }) {
  return <div className="table-wrap"><table><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

export function Legend() {
  return <div className="legend"><span><i className="lg-normal"/>Optimal</span><span><i className="lg-watch"/>Perlu perhatian</span><span><i className="lg-risk"/>Risiko</span></div>;
}

export function BarChart() {
  const groups = [[54,31,15],[58,28,14],[61,27,12],[63,26,11],[65,24,11],[68,22,10]];
  const months = ['Jun','Jul','Agu','Sep','Okt','Nov'];
  return <div className="bar-chart"><div className="chart-y"><span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0</span></div><div className="chart-plot"><div className="grid-lines">{groups.map((_, index) => <i key={index}/>)}</div><div className="bar-groups">{groups.map((group,index) => <div className="bar-group" key={months[index]}><div className="stacked-bar">{group.map((value,series) => <i key={series} style={{height:`${value}%`}}/>)}</div><span>{months[index]}</span></div>)}</div></div></div>;
}
