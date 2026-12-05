import Script from 'next/script';
import { gameMarkup } from './game-markup';
import './game.css';

export default function GamePage() {
  return (
    <>
      <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: gameMarkup }} />
      <Script src="/game.js" strategy="afterInteractive" />
    </>
  );
}
