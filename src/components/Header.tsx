"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ShoppingCart, ArrowRight, Menu, X } from "lucide-react";
import { useCart } from "@/context/CartContext";

export default function Header() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const router = useRouter();
  const { items, setIsCartOpen } = useCart();
  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);

  const toggleMobileMenu = () => {
    setIsMobileMenuOpen(!isMobileMenuOpen);
  };

  return (
    <>
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-gray-200 overflow-x-clip">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-4 flex items-center justify-between gap-2">
        <Link 
          href="/" 
          className="flex items-center min-w-0 shrink-0 sm:mr-4 xl:mr-6" 
          onClick={(e) => {
            if (e.detail === 3) {
              e.preventDefault();
              router.push('/admin');
            } else {
              setIsMobileMenuOpen(false);
            }
          }}
        >
          <picture>
            <source srcSet="/logo.webp" type="image/webp" />
            <img src="/logo.png" alt="Havoc RC Funzone Logo" width="206" height="61" className="h-[48px] sm:h-[60px] xl:h-[74px] w-auto max-w-[200px] sm:max-w-none object-contain" />
          </picture>
        </Link>
        
        <nav className="hidden xl:flex items-center gap-5 2xl:gap-7 font-sans text-[15px] font-bold text-gray-700 whitespace-nowrap">
          <Link href="/" className="hover:text-[#ff5a1f] transition-colors pb-1">Home</Link>
          <Link href="/ticket-type" className="hover:text-[#ff5a1f] transition-colors pb-1">Ticket Type</Link>
          <Link href="/tickets" className="hover:text-[#ff5a1f] transition-colors pb-1">Book Slots</Link>
          <Link href="/shop" className="hover:text-[#ff5a1f] transition-colors pb-1">Shop</Link>
          <Link href="/gallery" className="hover:text-[#ff5a1f] transition-colors pb-1">Gallery</Link>
          <Link href="/about" className="hover:text-[#ff5a1f] transition-colors pb-1">About</Link>
          <Link href="/team" className="hover:text-[#ff5a1f] transition-colors pb-1">Our Team</Link>
          <Link href="/contact" className="hover:text-[#ff5a1f] transition-colors pb-1">Contact</Link>
        </nav>

        <div className="flex items-center gap-2 sm:gap-4 xl:gap-6 shrink-0">
          <button 
            type="button"
            onClick={() => setIsCartOpen(true)}
            aria-label="Open Cart"
            className="relative p-2 text-gray-700 hover:text-[#ff5a1f] transition-colors shrink-0"
          >
            <ShoppingCart className="w-6 h-6 sm:w-7 sm:h-7" />
            {totalItems > 0 && (
              <span className="absolute -top-0.5 -right-0.5 bg-[#ff5a1f] text-white text-[10px] sm:text-xs font-black rounded-full h-5 min-w-[20px] px-1 flex items-center justify-center border-2 border-white shadow-sm animate-in zoom-in-50 duration-200">
                {totalItems}
              </span>
            )}
          </button>
          <Link href="/tickets" className="hidden md:flex bg-[#ff5a1f] hover:bg-[#e04812] text-white px-6 xl:px-8 py-3 xl:py-3.5 rounded-full font-sans text-[15px] xl:text-[16px] font-bold transition-colors items-center gap-2 shadow-md shadow-[#ff5a1f]/20 whitespace-nowrap shrink-0">
            Book Now <ArrowRight className="w-5 h-5" />
          </Link>
          <button
            type="button"
            aria-label={isMobileMenuOpen ? "Close menu" : "Open menu"}
            className="xl:hidden p-2 text-[#0d1b2a] hover:text-[#ff5a1f] transition-colors shrink-0"
            onClick={toggleMobileMenu}
          >
            {isMobileMenuOpen ? <X className="w-7 h-7" /> : <Menu className="w-7 h-7" />}
          </button>
        </div>
      </div>
    </header>

      {/* Mobile Slide-Out Drawer (outside <header> so backdrop-blur doesn't trap fixed positioning) */}
      {isMobileMenuOpen && (
        <div className="xl:hidden fixed inset-0 z-[100] flex justify-end">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
            onClick={toggleMobileMenu}
          />
          <div className="relative z-10 w-[82vw] max-w-[320px] h-[100dvh] bg-white shadow-2xl flex flex-col px-6 py-5 overflow-y-auto">
            <div className="flex items-center justify-end pb-4">
              <button
                type="button"
                aria-label="Close menu"
                onClick={toggleMobileMenu}
                className="p-2 text-[#0d1b2a] hover:text-[#ff5a1f] transition-colors"
              >
                <X className="w-7 h-7" />
              </button>
            </div>

            <nav className="flex-1 flex flex-col items-center justify-center gap-5 font-sans text-lg font-extrabold text-[#0d1b2a]">
              <Link href="/" className="hover:text-[#ff5a1f] transition-colors" onClick={toggleMobileMenu}>Home</Link>
              <Link href="/ticket-type" className="hover:text-[#ff5a1f] transition-colors" onClick={toggleMobileMenu}>Ticket Type</Link>
              <Link href="/tickets" className="hover:text-[#ff5a1f] transition-colors" onClick={toggleMobileMenu}>Book Slots</Link>
              <Link href="/shop" className="hover:text-[#ff5a1f] transition-colors" onClick={toggleMobileMenu}>Shop</Link>
              <Link href="/gallery" className="hover:text-[#ff5a1f] transition-colors" onClick={toggleMobileMenu}>Gallery</Link>
              <Link href="/about" className="hover:text-[#ff5a1f] transition-colors" onClick={toggleMobileMenu}>About</Link>
              <Link href="/team" className="hover:text-[#ff5a1f] transition-colors" onClick={toggleMobileMenu}>Our Team</Link>
              <Link href="/contact" className="hover:text-[#ff5a1f] transition-colors" onClick={toggleMobileMenu}>Contact</Link>

              <button
                type="button"
                aria-label="Open Cart"
                className="relative mt-2 p-2 text-[#0d1b2a] hover:text-[#ff5a1f] transition-colors"
                onClick={() => {
                  toggleMobileMenu();
                  setIsCartOpen(true);
                }}
              >
                <ShoppingCart className="w-7 h-7" />
                {totalItems > 0 && (
                  <span className="absolute -top-1 -right-1 bg-[#ff5a1f] text-white text-xs font-black rounded-full h-5 min-w-[20px] px-1 flex items-center justify-center border-2 border-white">
                    {totalItems}
                  </span>
                )}
              </button>

              <Link
                href="/tickets"
                className="mt-2 inline-flex bg-[#ff5a1f] hover:bg-[#e04812] text-white px-8 py-3.5 rounded-full font-bold text-base justify-center items-center gap-2 shadow-lg shadow-[#ff5a1f]/25"
                onClick={toggleMobileMenu}
              >
                Book Now <ArrowRight className="w-4 h-4" />
              </Link>
            </nav>
          </div>
        </div>
      )}
    </>
  );
}
