# RideScape - indoor bike trainer
# Copyright (C) 2026 Donatas Olsevičius
# SPDX-License-Identifier: AGPL-3.0-or-later

DOCKER = docker run --rm -i $$([ -t 0 ] && echo -t) -v "$(CURDIR)":/app -w /app -u $(shell id -u):$(shell id -g) -v ridescape-home:/home/node -e HOME=/home/node

NCS_ANT ?= $(HOME)/ncs/ant
NCS_VERSION = v3.2.4
FW_DIR = $(CURDIR)/firmware
FW_BUILD = $(FW_DIR)/build
FW_PKG = $(FW_DIR)/ant_hrm_bridge_dfu.zip
DFU_PORT = $(firstword $(wildcard /dev/serial/by-id/*Open_DFU_Bootloader*))

.PHONY: install dev test lint lint-fix notice notice-check firmware flash

install:
	$(DOCKER) node:22-alpine npm install

dev:
	$(DOCKER) -p 5173:5173 -e DEBUG=true node:22-alpine npm run dev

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

firmware:
	cd $(NCS_ANT) && nrfutil toolchain-manager launch --ncs-version $(NCS_VERSION) -- \
		west build -p -b nrf52840dongle/nrf52840 ant/samples/ble_ant_app_hrm -d $(FW_BUILD) -- \
		-Dble_ant_app_hrm_EXTRA_CONF_FILE=$(FW_DIR)/ant_hrm_bridge.conf
	nrfutil nrf5sdk-tools pkg generate --hw-version 52 --sd-req 0x00 --application-version 1 \
		--application $(FW_BUILD)/ble_ant_app_hrm/zephyr/zephyr.hex $(FW_PKG)

# Press the dongle's RESET button first (red LED pulses).
flash:
	@test -n "$(DFU_PORT)" || { echo "Dongle not in bootloader: press its RESET button"; exit 1; }
	nrfutil nrf5sdk-tools dfu usb-serial -pkg $(FW_PKG) -p $(DFU_PORT)
