import { useEffect, useState } from 'react';
import { greetingFor } from './greeting';

export function useGreeting(): string {
  const [greeting, setGreeting] = useState(() => greetingFor());
  useEffect(() => {
    const update = () => setGreeting(greetingFor());
    const interval = window.setInterval(update, 60_000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return greeting;
}
