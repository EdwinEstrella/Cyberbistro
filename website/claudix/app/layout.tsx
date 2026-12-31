import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";

const archivo = Archivo({
  axes: ["wdth"],
  subsets: ["latin"],
  variable: "--next-font-archivo",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Cloudix — Sistema para restaurantes",
  description: "Punto de venta, cocina, inventario, menú digital y facturación electrónica para restaurantes en República Dominicana.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${archivo.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-body">
        {children}
      </body>
    </html>
  );
}
