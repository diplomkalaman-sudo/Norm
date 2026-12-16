import { developer } from '../shared/author';
import './author-credit.css';

export default function AuthorCredit() {
  return <footer className="author-watermark" aria-label="Автор разработки">
    <span>Разработка — <strong>{developer.fullName}</strong></span>
    <span>{developer.position} · <a href={`mailto:${developer.email}`}>{developer.email}</a></span>
  </footer>;
}
