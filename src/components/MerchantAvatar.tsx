import React from 'react';
import {
  ArrowLeftRight,
  Building2,
  Car,
  CreditCard,
  Fuel,
  GraduationCap,
  HeartHandshake,
  Home,
  ShoppingBag,
  Smartphone,
  Sparkles,
  TrendingUp,
  Utensils,
  Wallet,
  Zap
} from 'lucide-react';

interface MerchantAvatarProps {
  title?: string;
  category?: string;
  type?: string;
  size?: 'sm' | 'md';
}

const getCategoryVisual = (category = '', type = '') => {
  const cat = category.toLowerCase();
  if (type === 'TRANSFER' || type === 'CREDIT_CARD_PAYMENT') {
    return {
      icon: ArrowLeftRight,
      cls: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30'
    };
  }
  if (type === 'INCOME' || cat.includes('salary') || cat.includes('income')) {
    return {
      icon: TrendingUp,
      cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
    };
  }
  if (cat.includes('grocery') || cat.includes('shopping') || cat.includes('amazon') || cat.includes('noon')) {
    return {
      icon: ShoppingBag,
      cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
    };
  }
  if (cat.includes('food') || cat.includes('dining') || cat.includes('restaurant') || cat.includes('coffee')) {
    return {
      icon: Utensils,
      cls: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30'
    };
  }
  if (cat.includes('fuel') || cat.includes('petrol') || cat.includes('adnoc') || cat.includes('enoc')) {
    return {
      icon: Fuel,
      cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
    };
  }
  if (cat.includes('transport') || cat.includes('salik') || cat.includes('nol') || cat.includes('uber') || cat.includes('careem')) {
    return {
      icon: Car,
      cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
    };
  }
  if (cat.includes('utility') || cat.includes('dewa') || cat.includes('electric') || cat.includes('internet') || cat.includes('fiber')) {
    return {
      icon: Zap,
      cls: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300 border-yellow-500/30'
    };
  }
  if (cat.includes('mobile') || cat.includes('etisalat') || cat.includes('du') || cat.includes('telecom')) {
    return {
      icon: Smartphone,
      cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
    };
  }
  if (cat.includes('rent') || cat.includes('home') || cat.includes('housing')) {
    return {
      icon: Home,
      cls: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30'
    };
  }
  if (cat.includes('school') || cat.includes('tuition') || cat.includes('education')) {
    return {
      icon: GraduationCap,
      cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
    };
  }
  if (cat.includes('khums') || cat.includes('charity') || cat.includes('donation') || cat.includes('sponsorship')) {
    return {
      icon: HeartHandshake,
      cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30'
    };
  }
  if (cat.includes('bank') || cat.includes('fee')) {
    return {
      icon: Building2,
      cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30'
    };
  }
  if (cat.includes('card')) {
    return {
      icon: CreditCard,
      cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
    };
  }
  return {
    icon: Wallet,
    cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
  };
};

export const MerchantAvatar: React.FC<MerchantAvatarProps> = ({
  title = '',
  category = '',
  type = '',
  size = 'md'
}) => {
  const { icon: Icon, cls } = getCategoryVisual(category, type);
  const cleanTitle = (title || '').trim();
  const useMonogram = cleanTitle.length >= 2 && type !== 'TRANSFER' && type !== 'CREDIT_CARD_PAYMENT' && !category.toLowerCase().includes('khums');
  const monogram = cleanTitle
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() || '')
    .join('');

  const dim = size === 'sm' ? 'h-8 w-8 text-[10px]' : 'h-9 w-9 text-xs';
  const iconDim = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';

  return (
    <div
      className={`${dim} rounded-xl flex items-center justify-center shrink-0 border font-extrabold tracking-tight ${cls}`}
      title={category || type}
    >
      {useMonogram && monogram ? (
        <span>{monogram}</span>
      ) : Icon === Wallet ? (
        <Sparkles className={iconDim} />
      ) : (
        <Icon className={iconDim} />
      )}
    </div>
  );
};
