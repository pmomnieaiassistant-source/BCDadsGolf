import { Empty, Top } from '../components/ui';
export function ComingLater({ title, text }: { title: string; text: string }) {
  return <main><Top /><h1>{title}</h1><Empty title="Not switched on yet"><p className="small">{text}</p><a className="btn" href="#/play">Go to Play</a></Empty></main>;
}
