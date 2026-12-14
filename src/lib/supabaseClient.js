import { createClient } from '@supabase/supabase-js';
import { isDemo, demoFetch, DEMO_URL } from '../demo/demo.js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// 체험판(?demo)에서는 진짜 서버 대신 브라우저 안의 예시 데이터로 동작함(src/demo/demo.js)
export const supabase = isDemo
  ? createClient(DEMO_URL, 'demo-anon-key', { global: { fetch: demoFetch } })
  : createClient(supabaseUrl, supabaseAnonKey);
