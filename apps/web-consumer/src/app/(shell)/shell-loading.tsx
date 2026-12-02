import type { ReactNode } from "react";
import { routeFor, type RouteId } from "@/lib/consumer-route-contract";
import { GeneratingPlaceScreen } from "@/components/consumer/GeneratingPlace";
import { HomeLoadingFrame } from "@/components/consumer/home/HomeLoadingFrame";
import { PlacePageSkeleton } from "@/components/consumer/overlay/DetailSkeletons";
import SearchLoading from "./(discovery)/search/loading";
import MeLoading from "./me/(hub)/loading";
import InstagramLoading from "./me/instagram/loading";
import PhoneLoading from "./me/phone/loading";
import PlanLoading from "./me/plan/loading";
import ProfileLoading from "./me/profile/loading";
import SettingsLoading from "./me/settings/(page)/loading";
import ContactLoading from "./me/settings/contact/loading";
import RefundsLoading from "./me/settings/refunds/loading";
import PayLoading from "./pay/(wallet)/loading";
import WalletLoading from "./wallet/loading";
import GiftLoading from "./me/gift/loading";
import SavedLoading from "./me/saved/loading";
import FeedbackLoading from "./me/settings/feedback/loading";
import ReservationPageLoading from "./reservation/[id]/loading";
import WalletPlaceLoading from "./wallet/place/[placeId]/loading";
import WalletGiftLoading from "./wallet/gift/[token]/loading";
import WalletAddCardLoading from "./wallet/cards/new/loading";
import WalletMethodsLoading from "./wallet/methods/loading";
import WalletSendLoading from "./wallet/send/loading";
import WalletPlaceSendLoading from "./wallet/place/[placeId]/send/loading";
import PlaceReserveLoading from "./place/[id]/reserve/loading";
import PlaceOfferLoading from "./place/[id]/offers/[voucher]/loading";
import PlaceOffersLoading from "./place/[id]/offers/loading";
import PlaceContactLoading from "./place/[id]/contact/loading";
import PlaceReportLoading from "./place/[id]/report/loading";
import PlaceUpgradeLoading from "./place/[id]/upgrade/loading";
import PlaceMenuLoading from "./place/[id]/menu/[menuId]/loading";
import PayPlaceLoading from "./pay/place/[placeId]/loading";
import PayCodeLoading from "./pay/code/loading";
import PayTabLoading from "./pay/bill/[billId]/loading";
import PayReceiptLoading from "./pay/receipt/[paymentId]/loading";
import VisitLoading from "./me/tickets/visits/[visitId]/loading";
import CreditLoading from "./me/tickets/credit/[placeId]/[entry]/loading";
import GiftTicketLoading from "./me/tickets/gift/[giftId]/loading";
import NotificationsLoading from "./me/notifications/loading";
import ReservationsLoading from "./me/reservations/loading";
import TicketsLoading from "./me/tickets/loading";
import ShareLoading from "./share/loading";
import IntegrationsLoading from "./me/integrations/loading";
import SignLoading from "./sign/loading";

// One frame per screen in the route map (MESITA-3646): a screen without one
// is a type error, never a blank card.
const FRAMES: Record<RouteId, () => ReactNode> = {
  home: () => <HomeLoadingFrame />,
  homePopular: () => <HomeLoadingFrame />,
  homeSocial: () => <HomeLoadingFrame />,
  homeSocialPerson: () => <HomeLoadingFrame />,
  search: () => <SearchLoading />,
  searchAdd: () => <SearchLoading />,
  searchGenerate: () => <SearchLoading />,
  searchAddDone: () => <SearchLoading />,
  place: () => <PlacePageSkeleton />,
  placeGoogle: () => (
    <div className="flex h-full min-h-0 flex-col">
      <GeneratingPlaceScreen variant="page" />
    </div>
  ),
  placeReserve: () => <PlaceReserveLoading />,
  placeOffer: () => <PlaceOfferLoading />,
  placeOffers: () => <PlaceOffersLoading />,
  placeContact: () => <PlaceContactLoading />,
  placeReport: () => <PlaceReportLoading />,
  placeUpgrade: () => <PlaceUpgradeLoading />,
  placeMenu: () => <PlaceMenuLoading />,
  reservation: () => <ReservationPageLoading />,
  reservationReschedule: () => <ReservationPageLoading />,
  pay: () => <PayLoading />,
  payPick: () => <PayCodeLoading />,
  payCode: () => <PayCodeLoading />,
  payPlace: () => <PayPlaceLoading />,
  payBill: () => <PayTabLoading />,
  payReceipt: () => <PayReceiptLoading />,
  // The Wallet, pushed from Pay (MESITA-3726).
  wallet: () => <WalletLoading />,
  walletPlace: () => <WalletPlaceLoading />,
  walletGift: () => <WalletGiftLoading />,
  walletAddCard: () => <WalletAddCardLoading />,
  walletCard: () => <WalletAddCardLoading />,
  walletMethods: () => <WalletMethodsLoading />,
  walletBuy: () => <PayLoading />,
  walletSend: () => <WalletSendLoading />,
  walletPlaceSend: () => <WalletPlaceSendLoading />,
  visit: () => <VisitLoading />,
  credit: () => <CreditLoading />,
  gift: () => <GiftTicketLoading />,
  share: () => <ShareLoading />,
  me: () => <MeLoading />,
  sign: () => <SignLoading />,
  meProfile: () => <ProfileLoading />,
  meInstagram: () => <InstagramLoading />,
  mePhone: () => <PhoneLoading />,
  // MESITA-5296: the VIP pages redirect to Me.
  meVip: () => <MeLoading />,
  meVipCode: () => <MeLoading />,
  meVipAgency: () => <MeLoading />,
  mePlan: () => <PlanLoading />,
  meGift: () => <GiftLoading />,
  meSaved: () => <SavedLoading />,
  meNotifications: () => <NotificationsLoading />,
  meReservations: () => <ReservationsLoading />,
  meReservationsPast: () => <ReservationsLoading />,
  meReservationsCalendar: () => <ReservationsLoading />,
  meTickets: () => <TicketsLoading />,
  meTicketsKind: () => <TicketsLoading />,
  meSettings: () => <SettingsLoading />,
  meSettingsContact: () => <ContactLoading />,
  meSettingsRefunds: () => <RefundsLoading />,
  meSettingsFeedback: () => <FeedbackLoading />,
  meIntegrations: () => <IntegrationsLoading />,
};

// THE PLACEHOLDER IS THE LOADING SCREEN, NEVER A SPINNER (Pato, MESITA-2840:
// "why spinning and then placeholder, don't do that. just use the
// placeholder directly"). A tap on the bar lands on
// the (shell) boundary, and a full page load on the root one, before the
// target's own loading.tsx can mount; both drew a centred spinner, so Home
// came in as spinner → tiles. Both now draw the target's own frame, picked
// by the bare path (the proxy's x-pathname, which names the target on
// a navigation's request too). A place open that fell back to a full load
// (lib/navigate.ts) lands here too, so it draws the profile's silhouette,
// never a blank card with Home lit (Pato, MESITA-2973). Each Me box draws its
// own frame too (MESITA-3013): a hard load of /me/profile used to land on an
// empty card. The frame is the route map's (FRAMES above); an address with
// no row (a redirect on its way) gets the plain background.
export function ShellLoadingFor({ bare }: { bare: string }) {
  const id = routeFor(bare);
  if (id) return FRAMES[id]();
  return <div className="bg-background min-h-0 flex-1" aria-busy />;
}
