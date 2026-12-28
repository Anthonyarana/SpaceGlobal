// Marco de /registro y /entrar: el formulario en una tarjeta sobre la franja celeste (T451).
import { Outlet } from 'react-router';

export function AuthLayout() {
  return (
    <div className="flex-1 bg-linear-to-b from-brand from-[13rem] to-background to-[13rem] px-3 py-7 sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-[560px] rounded-2xl border bg-background px-4 py-7 shadow-card sm:p-10">
        <Outlet />
      </div>
    </div>
  );
}
