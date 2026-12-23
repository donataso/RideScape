# RideScape - indoor bike trainer
# Copyright (C) 2026 Donatas Olsevičius
# SPDX-License-Identifier: AGPL-3.0-or-later

DOCKER = docker run --rm -i $$([ -t 0 ] && echo -t) -v "$(CURDIR)":/app -w /app -u $(shell id -u):$(shell id -g) -v ridescape-home:/home/node -e HOME=/home/node

NCS_ANT ?= $(HOME)/ncs/ant
NCS_VERSION = v3.2.4
WEST = nrfutil toolchain-manager launch --ncs-version $(NCS_VERSION) -- west

HR_DIR = $(CURDIR)/hr-proxy
HR_BUILD = $(CURDIR)/.build/hr-proxy
HR_PKG = $(HR_BUILD)/ant_hrm_bridge_dfu.zip
DFU_PORT = $(firstword $(wildcard /dev/serial/by-id/*Open_DFU_Bootloader*))

FW_DIR = $(CURDIR)/firmware
FW_BUILD = $(CURDIR)/.build/firmware$(if $(filter true,$(DEBUG)),-debug)
FW_DEBUG_CONF = $(if $(filter true,$(DEBUG)),-- -Dfirmware_EXTRA_CONF_FILE=$(FW_DIR)/debug.conf)
FW_APP_BUILD = $(FW_BUILD)/firmware
FW_PORT = $(firstword $(wildcard /dev/serial/by-id/*RideScape*))

.PHONY: install dev build test lint lint-fix notice notice-check hr-proxy hr-proxy-flash firmware firmware-flash

install:
	$(DOCKER) node:22-alpine npm install

dev:
	$(DOCKER) -p 5173:5173 -e DEBUG=true node:22-alpine npm run dev

build:
	$(DOCKER) node:22-alpine npm run build

test:
	$(DOCKER) node:22-alpine npm test

lint: notice-check
	$(DOCKER) node:22-alpine npm run lint

lint-fix:
	$(DOCKER) node:22-alpine npm run lint -- --fix

NOTICE_BUILD = .build/notice

notice:
	mkdir -p $(NOTICE_BUILD)
	$(DOCKER) -e NOTICE_MODULES=/app/$(NOTICE_BUILD)/modules.json node:22-alpine \
		npx vite build --outDir $(NOTICE_BUILD)/dist --emptyOutDir
	python3 scripts/notice.py generate

notice-check:
	python3 scripts/notice.py check

hr-proxy:
	cd $(NCS_ANT) && $(WEST) build -p -b nrf52840dongle/nrf52840 ant/samples/ble_ant_app_hrm -d $(HR_BUILD) -- \
		-Dble_ant_app_hrm_EXTRA_CONF_FILE=$(HR_DIR)/ant_hrm_bridge.conf
	nrfutil nrf5sdk-tools pkg generate --hw-version 52 --sd-req 0x00 --application-version 1 \
		--application $(HR_BUILD)/ble_ant_app_hrm/zephyr/zephyr.hex $(HR_PKG)

# Press the dongle's RESET button first (red LED pulses).
hr-proxy-flash:
	@test -n "$(DFU_PORT)" || { echo "Dongle not in bootloader: press its RESET button"; exit 1; }
	nrfutil nrf5sdk-tools dfu usb-serial -pkg $(HR_PKG) -p $(DFU_PORT)

firmware:
	cd $(NCS_ANT) && $(WEST) build -b promicro_nrf52840/nrf52840/uf2 -s $(FW_DIR) -d $(FW_BUILD) $(FW_DEBUG_CONF)

# First time, or when the app does not run: double-tap the reset button.
firmware-flash:
	python3 $(FW_DIR)/scripts/flash.py $(FW_APP_BUILD)/zephyr/zephyr.uf2 $(if $(FW_PORT),--port $(FW_PORT))
