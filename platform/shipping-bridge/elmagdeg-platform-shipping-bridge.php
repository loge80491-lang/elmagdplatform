<?php
/**
 * Plugin Name: Elmagdeg Platform Shipping Bridge
 * Description: Arabic RTL shipping section for the Elmagdeg Platform page.
 * Version: 0.1.2
 * Author: Elmagdeg
 * Text Domain: elmagdeg-platform-shipping
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Elmagdeg_Platform_Shipping_Bridge {
	const VERSION = '0.1.2';

	public static function init() {
		add_shortcode( 'elmagdeg_platform_shipping', array( __CLASS__, 'render' ) );
	}

	public static function render( $atts = array(), $content = null ) {
		$atts = shortcode_atts(
			array(
				'whatsapp'  => '201142209001',
				'store_url'       => home_url( '/متجر-المجد/' ),
				'enable_tracking' => '0',
			),
			$atts,
			'elmagdeg_platform_shipping'
		);

		$whatsapp = preg_replace( '/[^0-9]/', '', (string) $atts['whatsapp'] );
		if ( ! preg_match( '/^[0-9]{8,15}$/', $whatsapp ) ) {
			$whatsapp = '201142209001';
		}

		$store_url = esc_url( $atts['store_url'] );
		if ( empty( $store_url ) ) {
			$store_url = esc_url( home_url( '/متجر-المجد/' ) );
		}

		$whatsapp_url = 'https://wa.me/' . $whatsapp . '?text=' . rawurlencode( 'مرحباً، أريد الاستفسار عن خدمة الشحن من منصة المجد.' );
		$tracking_available = shortcode_exists( 'elmagdeg_shipping_track' );
		$tracking_enabled   = in_array( strtolower( (string) $atts['enable_tracking'] ), array( '1', 'true', 'yes' ), true );
		$section_id = function_exists( 'wp_unique_id' ) ? wp_unique_id( 'elmagdeg-shipping-' ) : 'elmagdeg-shipping-' . substr( md5( __FILE__ ), 0, 8 );

		ob_start();
		?>
		<section class="elmagdeg-platform-shipping" dir="rtl" aria-labelledby="<?php echo esc_attr( $section_id ); ?>-title">
			<style>
				.elmagdeg-platform-shipping{--em-gold:#d4af37;--em-navy:#0f2040;--em-cream:#f7f3e9;margin:24px 0;font-family:inherit;color:var(--em-navy)}
				.elmagdeg-platform-shipping *{box-sizing:border-box}
				.elmagdeg-platform-shipping .em-ship-hero{background:linear-gradient(125deg,var(--em-navy),#1b3765);color:#fff;border-radius:18px;padding:clamp(22px,4vw,38px);border:1px solid rgba(212,175,55,.55)}
				.elmagdeg-platform-shipping h2{color:inherit;font-size:clamp(24px,3vw,34px);line-height:1.35;margin:0 0 12px}
				.elmagdeg-platform-shipping p{line-height:1.9;margin:0 0 14px}
				.elmagdeg-platform-shipping .em-ship-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}
				.elmagdeg-platform-shipping .em-ship-btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:11px 18px;border-radius:10px;text-decoration:none!important;font-weight:700;border:1px solid var(--em-gold);background:var(--em-gold);color:#17233b!important}
				.elmagdeg-platform-shipping .em-ship-btn.alt{background:transparent;color:#fff!important;border-color:rgba(255,255,255,.65)}
				.elmagdeg-platform-shipping .em-ship-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px;margin-top:16px}
				.elmagdeg-platform-shipping .em-ship-card{background:var(--em-cream);border:1px solid #e5dcc7;border-radius:14px;padding:18px}
				.elmagdeg-platform-shipping .em-ship-card h3{font-size:18px;color:var(--em-navy);margin:0 0 8px}
				.elmagdeg-platform-shipping .em-ship-track{margin-top:18px;padding:18px;border:1px solid #e5dcc7;border-radius:14px;background:#fff}
				.elmagdeg-platform-shipping .em-ship-note{font-size:13px;color:#5b6473;margin-top:12px}
				.elmagdeg-platform-shipping a:focus-visible{outline:3px solid var(--em-navy);outline-offset:3px}
				@media(max-width:520px){.elmagdeg-platform-shipping .em-ship-actions{flex-direction:column}.elmagdeg-platform-shipping .em-ship-btn{width:100%}}
			</style>
			<div class="em-ship-hero">
				<h2 id="<?php echo esc_attr( $section_id ); ?>-title">الشحن والخدمات اللوجستية من منصة المجد</h2>
				<p>تابع طلبات الشحن وتواصل معنا لتنسيق استلام وتسليم المنتجات والخامات. تفاصيل التكلفة والتغطية وموعد التسليم يتم تأكيدها قبل الاتفاق.</p>
				<div class="em-ship-actions">
					<a class="em-ship-btn" href="<?php echo esc_url( $whatsapp_url ); ?>" target="_blank" rel="noopener noreferrer">استفسر عن الشحن عبر واتساب</a>
					<a class="em-ship-btn alt" href="<?php echo esc_url( $store_url ); ?>">تصفح متجر المجد</a>
				</div>
			</div>
			<div class="em-ship-grid">
				<div class="em-ship-card"><h3>شحن مشتريات المتجر</h3><p>استفسر عن إمكانية شحن المنتجات ومواد ومستلزمات الأعمال قبل تأكيد الطلب.</p></div>
				<div class="em-ship-card"><h3>تتبع الشحنة</h3><p>استخدم رقم التتبع الصادر لك لمعرفة آخر حالة مسجلة للشحنة.</p></div>
				<div class="em-ship-card"><h3>تنسيق الاستلام والتسليم</h3><p>تواصل مع فريق المجد لمراجعة بيانات الشحنة وتفاصيل التنسيق المتاحة.</p></div>
			</div>
			<div class="em-ship-track">
				<h3>استعلام عن شحنة</h3>
				<?php if ( $tracking_available && $tracking_enabled ) : ?>
					<?php echo do_shortcode( '[elmagdeg_shipping_track]' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<?php else : ?>
					<p>التتبع المباشر غير مفعّل للعرض العام حالياً ضمن مراجعة الخصوصية والحماية. للاستعلام، تواصل معنا عبر واتساب واذكر رقم الشحنة فقط.</p>
					<a class="em-ship-btn" href="<?php echo esc_url( $whatsapp_url ); ?>" target="_blank" rel="noopener noreferrer">الاستعلام عبر واتساب</a>
				<?php endif; ?>
				<p class="em-ship-note">لخصوصيتك، لا ترسل كلمات مرور أو بيانات دفع أو مستندات شخصية في خانة الاستعلام. لا تعرض هذه الواجهة موقعاً جغرافياً مباشراً أو وقت وصول مضموناً.</p>
			</div>
		</section>
		<?php
		return ob_get_clean();
	}
}

Elmagdeg_Platform_Shipping_Bridge::init();
