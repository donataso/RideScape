#include <zephyr/device.h>
#include <zephyr/drivers/uart.h>
#include <zephyr/kernel.h>
#include <zephyr/sys/reboot.h>
#include <hal/nrf_power.h>

#define TOUCH_BAUD 1200
#define POLL_MS 100
#define UF2_BOOTLOADER_MAGIC 0x57

static const struct device *const console_dev = DEVICE_DT_GET(DT_CHOSEN(zephyr_console));

static void touch_watch(void *a, void *b, void *c)
{
    int touch_reads = 0;

        /* Ignore line-coding changes during USB enumeration. */
    k_msleep(2000);

    while (1) {
        struct uart_config cfg;

        if (device_is_ready(console_dev) && uart_config_get(console_dev, &cfg) == 0 &&
            cfg.baudrate == TOUCH_BAUD) {
            touch_reads++;
        } else {
            touch_reads = 0;
        }

        if (touch_reads >= 2) {
            nrf_power_gpregret_set(NRF_POWER, 0, UF2_BOOTLOADER_MAGIC);
            sys_reboot(SYS_REBOOT_WARM);
        }

        k_msleep(POLL_MS);
    }
}

K_THREAD_DEFINE(touch_watch_id, 512, touch_watch, NULL, NULL, NULL, 7, 0, 0); // NOLINT(bugprone-branch-clone)
