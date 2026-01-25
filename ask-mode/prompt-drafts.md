# Prompt for "4 Sequential Digit Differ" Tab Implementation

```
Create a new tab that will be added to the More dropdown navbar. This tab should not appear in the main navbar, but should appear in the More dropdown list when the More tab is clicked. The tab should be called "4 Sequential Digit Differ" or a similar appropriate name.

First, add this new tab to the More dropdown component. Go to the more-dropdown.tsx file and add the new tab to the tabs array. The tab should have an appropriate icon from these available quill icons - pick the best icon that fits the context of sequential digit differ trading strategies, but it should be unique and not used by any other tab. Make sure the icon you choose is not already used by another tab. Currently used icons include LabelPairedChartTrendUpCaptionRegularIcon (used by O&U-E&O), LabelPairedChartLineUpDownCaptionRegularIcon (used by O&U B-G and O&U D.C), LabelPairedChartMixedCaptionRegularIcon (used by Analysis), LabelPairedChartLineCaptionRegularIcon (used by Charts), LabelPairedArrowsRotateCaptionRegularIcon (used by Copy Trading), LabelPairedChartCandlestickCaptionRegularIcon (used by Auto Hedge O&U), LabelPairedChartAreaCaptionRegularIcon (used by Speed...E/O Percentage switch), LabelPairedChartOhlcCaptionRegularIcon (used by Random Pro Max), and the icons used by other More dropdown tabs. Consider using an icon like LabelPairedBriefcaseCaptionRegularIcon, LabelPairedBullhornCaptionRegularIcon, or another appropriate icon that represents sequential digit differ strategies and is not already in use.

[BoxArchiveCircleArrowUpSmFillIcon, LabelPairedBoxArchiveCircleArrowUpSmRegularIcon, LabelPairedBoxArchiveCircleArrowUpXlBoldIcon, LabelPairedBoxArchiveCircleArrowUpXlFillIcon, LabelPairedBoxArchiveCircleArrowUpXlRegularIcon, LabelPairedBriefcaseCaptionBoldIcon, LabelPairedBriefcaseCaptionFillIcon, LabelPairedBriefcaseCaptionRegularIcon, LabelPairedBriefcaseLgBoldIcon, LabelPairedBriefcaseLgFillIcon, LabelPairedBriefcaseLgRegularIcon, LabelPairedBriefcaseMdBoldIcon, LabelPairedBriefcaseMdFillIcon, LabelPairedBriefcaseMdRegularIcon, LabelPairedBriefcaseSmBoldIcon, LabelPairedBriefcaseSmFillIcon, LabelPairedBriefcaseSmRegularIcon, LabelPairedBriefcaseXlBoldIcon, LabelPairedBriefcaseXlFillIcon, LabelPairedBriefcaseXlRegularIcon, LabelPairedBullhornCaptionBoldIcon, LabelPairedBullhornCaptionFillIcon, LabelPairedBullhornCaptionRegularIcon, LabelPairedBullhornLgBoldIcon, LabelPairedBullhornLgFillIcon, LabelPairedBullhornLgRegularIcon, LabelPairedBullhornMdBoldIcon, LabelPairedBullhornMdFillIcon, LabelPairedBullhornMdRegularIcon, LabelPairedBullhornSmBoldIcon, LabelPairedBullhornSmFillIcon, LabelPairedBullhornSmRegularIcon, LabelPairedBullhornXlBoldIcon, LabelPairedBullhornXlFillIcon, LabelPairedBullhornXlRegularIcon, LabelPairedCalendarCaptionBoldIcon, LabelPairedCalendarCaptionFillIcon, LabelPairedCalendarCaptionRegularIcon, LabelPairedCalendarLgBoldIcon, LabelPairedCalendarLgFillIcon, LabelPairedCalendarLgRegularIcon, LabelPairedCalendarMdBoldIcon, LabelPairedCalendarMdFillIcon, LabelPairedCalendarMdRegularIcon, LabelPairedCalendarRangeCaptionBoldIcon, LabelPairedCalendarRangeCaptionFillIcon, LabelPairedCalendarRangeCaptionRegularIcon, LabelPairedCalendarRangeLgBoldIcon, LabelPairedCalendarRangeLgFillIcon, LabelPairedCalendarRangeLgRegularIcon, LabelPairedCalendarRangeMdBoldIcon, LabelPairedCalendarRangeMdFillIcon, LabelPairedCalendarRangeMdRegularIcon, LabelPairedCalendarRangeSmBoldIcon, LabelPairedCalendarRangeSmFillIcon, LabelPairedCalendarRangeSmRegularIcon, LabelPairedCalendarRangeXlBoldIcon, LabelPairedCalendarRangeXlFillIcon, LabelPairedCalendarRangeXlRegularIcon, LabelPairedCalendarSmBoldIcon, LabelPairedCalendarSmFillIcon, LabelPairedCalendarSmRegularIcon, LabelPairedCalendarXlBoldIcon, LabelPairedCalendarXlFillIcon, LabelPairedCalendarXlRegularIcon, LabelPairedCameraCaptionBoldIcon, LabelPairedCameraCaptionFillIcon, LabelPairedCameraCaptionRegularIcon, LabelPairedCameraLgBoldIcon, LabelPairedCameraLgFillIcon, LabelPairedCameraLgRegularIcon, LabelPairedCameraMdBoldIcon, LabelPairedCameraMdFillIcon, LabelPairedCameraMdRegularIcon, LabelPairedCameraSmBoldIcon, LabelPairedCameraSmFillIcon, LabelPairedCameraSmRegularIcon, LabelPairedCameraXlBoldIcon, LabelPairedCameraXlFillIcon, LabelPairedCameraXlRegularIcon, LabelPairedCaretDownCaptionBoldIcon, LabelPairedCaretDownCaptionFillIcon, LabelPairedCaretDownCaptionRegularIcon, LabelPairedCaretDownLgBoldIcon, LabelPairedCaretDownLgFillIcon, LabelPairedCaretDownLgRegularIcon, LabelPairedCaretDownMdBoldIcon, LabelPairedCaretDownMdFillIcon, LabelPairedCaretDownMdRegularIcon, LabelPairedCaretDownSmBoldIcon, LabelPairedCaretDownSmFillIcon, LabelPairedCaretDownSmRegularIcon, LabelPairedCaretDownXlBoldIcon, LabelPairedCaretDownXlFillIcon, LabelPairedCaretDownXlRegularIcon, LabelPairedCaretUpCaptionBoldIcon, LabelPairedCaretUpCaptionFillIcon, LabelPairedCaretUpCaptionRegularIcon, LabelPairedCaretUpLgBoldIcon, LabelPairedCaretUpLgFillIcon, LabelPairedCaretUpLgRegularIcon, LabelPairedCaretUpMdBoldIcon, LabelPairedCaretUpMdFillIcon, LabelPairedCaretUpMdRegularIcon, LabelPairedCaretUpSmBoldIcon, LabelPairedCaretUpSmFillIcon, LabelPairedCaretUpSmRegularIcon, LabelPairedCaretUpXlBoldIcon, LabelPairedCaretUpXlFillIcon, LabelPairedCaretUpXlRegularIcon, LabelPairedCashRegisterCaptionBoldIcon, LabelPairedCashRegisterCaptionFillIcon, LabelPairedCashRegisterCaptionRegularIcon, LabelPairedCashRegisterLgBoldIcon, LabelPairedCashRegisterLgFillIcon, LabelPairedCashRegisterLgRegularIcon, LabelPairedCashRegisterMdBoldIcon, LabelPairedCashRegisterMdFillIcon, LabelPairedCashRegisterMdRegularIcon, LabelPairedCashRegisterSmBoldIcon, LabelPairedCashRegisterSmFillIcon, LabelPairedCashRegisterSmRegularIcon, LabelPairedCashRegisterXlBoldIcon, LabelPairedCashRegisterXlFillIcon, LabelPairedCashRegisterXlRegularIcon, LabelPairedChartAreaCaptionBoldIcon, LabelPairedChartAreaCaptionFillIcon, LabelPairedChartAreaCaptionRegularIcon, LabelPairedChartAreaLgBoldIcon, LabelPairedChartAreaLgFillIcon, LabelPairedChartAreaLgRegularIcon, LabelPairedChartAreaMdBoldIcon, LabelPairedChartAreaMdFillIcon, LabelPairedChartAreaMdRegularIcon, LabelPairedChartAreaSmBoldIcon, LabelPairedChartAreaSmFillIcon, LabelPairedChartAreaSmRegularIcon, LabelPairedChartAreaXlBoldIcon, LabelPairedChartAreaXlFillIcon, LabelPairedChartAreaXlRegularIcon, LabelPairedChartCandlestickCaptionBoldIcon, LabelPairedChartCandlestickCaptionFillIcon, LabelPairedChartCandlestickCaptionRegularIcon, LabelPairedChartCandlestickLgBoldIcon, LabelPairedChartCandlestickLgFillIcon, LabelPairedChartCandlestickLgRegularIcon, LabelPairedChartCandlestickMdBoldIcon, LabelPairedChartCandlestickMdFillIcon, LabelPairedChartCandlestickMdRegularIcon, LabelPairedChartCandlestickSmBoldIcon, LabelPairedChartCandlestickSmFillIcon, LabelPairedChartCandlestickSmRegularIcon, LabelPairedChartCandlestickXlBoldIcon, LabelPairedChartCandlestickXlFillIcon, LabelPairedChartCandlestickXlRegularIcon, LabelPairedChartLineCaptionBoldIcon, LabelPairedChartLineCaptionFillIcon, LabelPairedChartLineCaptionRegularIcon, LabelPairedChartLineLgBoldIcon, LabelPairedChartLineLgFillIcon, LabelPairedChartLineLgRegularIcon, LabelPairedChartLineMdBoldIcon, LabelPairedChartLineMdFillIcon, LabelPairedChartLineMdRegularIcon, LabelPairedChartLineSmBoldIcon, LabelPairedChartLineSmFillIcon, LabelPairedChartLineSmRegularIcon, LabelPairedChartLineUpDownCaptionBoldIcon, LabelPairedChartLineUpDownCaptionFillIcon, LabelPairedChartLineUpDownCaptionRegularIcon, LabelPairedChartLineUpDownLgBoldIcon, LabelPairedChartLineUpDownLgFillIcon, LabelPairedChartLineUpDownLgRegularIcon, LabelPairedChartLineUpDownMdBoldIcon, LabelPairedChartLineUpDownMdFillIcon, LabelPairedChartLineUpDownMdRegularIcon, LabelPairedChartLineUpDownSmBoldIcon, LabelPairedChartLineUpDownSmFillIcon, LabelPairedChartLineUpDownSmRegularIcon, LabelPairedChartLineUpDownXlBoldIcon, LabelPairedChartLineUpDownXlFillIcon, LabelPairedChartLineUpDownXlRegularIcon, LabelPairedChartLineXlBoldIcon, LabelPairedChartLineXlFillIcon, LabelPairedChartLineXlRegularIcon, LabelPairedChartMixedCaptionBoldIcon, LabelPairedChartMixedCaptionFillIcon, LabelPairedChartMixedCaptionRegularIcon, LabelPairedChartMixedLgBoldIcon, LabelPairedChartMixedLgFillIcon, LabelPairedChartMixedLgRegularIcon, LabelPairedChartMixedMdBoldIcon, LabelPairedChartMixedMdFillIcon, LabelPairedChartMixedMdRegularIcon, LabelPairedChartMixedSmBoldIcon, LabelPairedChartMixedSmFillIcon, LabelPairedChartMixedSmRegularIcon, LabelPairedChartMixedXlBoldIcon, LabelPairedChartMixedXlFillIcon, LabelPairedChartMixedXlRegularIcon, LabelPairedChartOhlcCaptionBoldIcon, LabelPairedChartOhlcCaptionFillIcon, LabelPairedChartOhlcCaptionRegularIcon, LabelPairedChartOhlcLgBoldIcon, LabelPairedChartOhlcLgFillIcon, LabelPairedChartOhlcLgRegularIcon, LabelPairedChartOhlcMdBoldIcon, LabelPairedChartOhlcMdFillIcon, LabelPairedChartOhlcMdRegularIcon, LabelPairedChartOhlcSmBoldIcon, LabelPairedChartOhlcSmFillIcon, LabelPairedChartOhlcSmRegularIcon, LabelPairedChartOhlcXlBoldIcon, LabelPairedChartOhlcXlFillIcon, LabelPairedChartOhlcXlRegularIcon, LabelPairedChartTradingviewCaptionBoldIcon, LabelPairedChartTradingviewCaptionFillIcon, LabelPairedChartTradingviewCaptionRegularIcon, LabelPairedChartTradingviewLgBoldIcon, LabelPairedChartTradingviewLgFillIcon, LabelPairedChartTradingviewLgRegularIcon, LabelPairedChartTradingviewMdBoldIcon, LabelPairedChartTradingviewMdFillIcon, LabelPairedChartTradingviewMdRegularIcon, LabelPairedChartTradingviewSmBoldIcon, LabelPairedChartTradingviewSmFillIcon, LabelPairedChartTradingviewSmRegularIcon, LabelPairedChartTradingviewXlBoldIcon, LabelPairedChartTradingviewXlFillIcon, LabelPairedChartTradingviewXlRegularIcon, LabelPairedChartTrendDownCaptionBoldIcon, LabelPairedChartTrendDownCaptionFillIcon, LabelPairedChartTrendDownCaptionRegularIcon, LabelPairedChartTrendDownLgBoldIcon, LabelPairedChartTrendDownLgFillIcon, LabelPairedChartTrendDownLgRegularIcon, LabelPairedChartTrendDownMdBoldIcon, LabelPairedChartTrendDownMdFillIcon, LabelPairedChartTrendDownMdRegularIcon, LabelPairedChartTrendDownSmBoldIcon, LabelPairedChartTrendDownSmFillIcon, LabelPairedChartTrendDownSmRegularIcon, LabelPairedChartTrendDownXlBoldIcon, LabelPairedChartTrendDownXlFillIcon, LabelPairedChartTrendDownXlRegularIcon, LabelPairedChartTrendSidewayCaptionBoldIcon, LabelPairedChartTrendSidewayCaptionFillIcon, LabelPairedChartTrendSidewayCaptionRegularIcon, LabelPairedChartTrendSidewayLgBoldIcon, LabelPairedChartTrendSidewayLgFillIcon, LabelPairedChartTrendSidewayLgRegularIcon, LabelPairedChartTrendSidewayMdBoldIcon, LabelPairedChartTrendSidewayMdFillIcon, LabelPairedChartTrendSidewayMdRegularIcon, LabelPairedChartTrendSidewaySmBoldIcon, LabelPairedChartTrendSidewaySmFillIcon, LabelPairedChartTrendSidewaySmRegularIcon, LabelPairedChartTrendSidewayXlBoldIcon, LabelPairedChartTrendSidewayXlFillIcon, LabelPairedChartTrendSidewayXlRegularIcon, LabelPairedChartTrendUpCaptionBoldIcon, LabelPairedChartTrendUpCaptionFillIcon, LabelPairedChartTrendUpCaptionRegularIcon, LabelPairedChartTrendUpLgBoldIcon, LabelPairedChartTrendUpLgFillIcon, LabelPairedChartTrendUpLgRegularIcon, LabelPairedChartTrendUpMdBoldIcon, LabelPairedChartTrendUpMdFillIcon, LabelPairedChartTrendUpMdRegularIcon, LabelPairedChartTrendUpSmBoldIcon, LabelPairedChartTrendUpSmFillIcon, LabelPairedChartTrendUpSmRegularIcon, LabelPairedChartTrendUpXlBoldIcon, LabelPairedChartTrendUpXlFillIcon, LabelPairedChartTrendUpXlRegularIcon, LabelPairedCheckCaptionBoldIcon, LabelPairedCheckCaptionFillIcon, LabelPairedCheckCaptionRegularIcon, LabelPairedCheckLgBoldIcon, LabelPairedCheckLgFillIcon, LabelPairedCheckLgRegularIcon, LabelPairedCheckMdBoldIcon, LabelPairedCheckMdFillIcon, LabelPairedCheckMdRegularIcon, LabelPairedCheckSmBoldIcon, LabelPairedCheckSmFillIcon, LabelPairedCheckSmRegularIcon, LabelPairedCheckXlBoldIcon, LabelPairedCheckXlFillIcon, LabelPairedCheckXlRegularIcon, LabelPairedChevronDownCaptionBoldIcon, LabelPairedChevronDownCaptionFillIcon, LabelPairedChevronDownCaptionRegularIcon, LabelPairedChevronDownLgBoldIcon, LabelPairedChevronDownLgFillIcon, LabelPairedChevronDownLgRegularIcon, LabelPairedChevronDownMdBoldIcon, LabelPairedChevronDownMdFillIcon, LabelPairedChevronDownMdRegularIcon, LabelPairedChevronDownSmBoldIcon, LabelPairedChevronDownSmFillIcon, LabelPairedChevronDownSmRegularIcon, LabelPairedChevronDownXlBoldIcon, LabelPairedChevronDownXlFillIcon, LabelPairedChevronDownXlRegularIcon, LabelPairedChevronLeftCaptionBoldIcon, LabelPairedChevronLeftCaptionFillIcon, LabelPairedChevronLeftCaptionRegularIcon, LabelPairedChevronLeftLgBoldIcon, LabelPairedChevronLeftLgFillIcon, LabelPairedChevronLeftLgRegularIcon, LabelPairedChevronLeftMdBoldIcon, LabelPairedChevronLeftMdFillIcon, LabelPairedChevronLeftMdRegularIcon, LabelPairedChevronLeftSmBoldIcon, LabelPairedChevronLeftSmFillIcon, LabelPairedChevronLeftSmRegularIcon, LabelPairedChevronLeftXlBoldIcon, LabelPairedChevronLeftXlFillIcon, LabelPairedChevronLeftXlRegularIcon, LabelPairedChevronRightCaptionBoldIcon, LabelPairedChevronRightCaptionFillIcon, LabelPairedChevronRightCaptionRegularIcon, LabelPairedChevronRightLgBoldIcon, LabelPairedChevronRightLgFillIcon, LabelPairedChevronRightLgRegularIcon, LabelPairedChevronRightMdBoldIcon, LabelPairedChevronRightMdFillIcon, LabelPairedChevronRightMdRegularIcon, LabelPairedChevronRightSmBoldIcon, LabelPairedChevronRightSmFillIcon, LabelPairedChevronRightSmRegularIcon, LabelPairedChevronRightXlBoldIcon, LabelPairedChevronRightXlFillIcon, LabelPairedChevronRightXlRegularIcon, LabelPairedChevronUpCaptionBoldIcon, LabelPairedChevronUpCaptionFillIcon, LabelPairedChevronUpCaptionRegularIcon, LabelPairedChevronUpLgBoldIcon, LabelPairedChevronUpLgFillIcon, LabelPairedChevronUpLgRegularIcon, LabelPairedChevronUpMdBoldIcon, LabelPairedChevronUpMdFillIcon, LabelPairedChevronUpMdRegularIcon, LabelPairedChevronUpSmBoldIcon, LabelPairedChevronUpSmFillIcon, LabelPairedChevronUpSmRegularIcon, LabelPairedChevronUpXlBoldIcon, LabelPairedChevronUpXlFillIcon, LabelPairedChevronUpXlRegularIcon, LabelPairedChevronsDownCaptionBoldIcon, LabelPairedChevronsDownCaptionFillIcon, LabelPairedChevronsDownCaptionRegularIcon, LabelPairedChevronsDownLgBoldIcon, LabelPairedChevronsDownLgFillIcon, LabelPairedChevronsDownLgRegularIcon, LabelPairedChevronsDownMdBoldIcon, LabelPairedChevronsDownMdFillIcon, LabelPairedChevronsDownMdRegularIcon, LabelPairedChevronsDownSmBoldIcon, LabelPairedChevronsDownSmFillIcon, LabelPairedChevronsDownSmRegularIcon, LabelPairedChevronsDownXlBoldIcon, LabelPairedChevronsDownXlFillIcon, LabelPairedChevronsDownXlRegularIcon, LabelPairedChevronsLeftCaptionBoldIcon, LabelPairedChevronsLeftCaptionFillIcon, LabelPairedChevronsLeftCaptionRegularIcon, LabelPairedChevronsLeftLgBoldIcon, LabelPairedChevronsLeftLgFillIcon, LabelPairedChevronsLeftLgRegularIcon, LabelPairedChevronsLeftMdBoldIcon, LabelPairedChevronsLeftMdFillIcon, LabelPairedChevronsLeftMdRegularIcon, LabelPairedChevronsLeftSmBoldIcon, LabelPairedChevronsLeftSmFillIcon, LabelPairedChevronsLeftSmRegularIcon, LabelPairedChevronsLeftXlBoldIcon, LabelPairedChevronsLeftXlFillIcon, LabelPairedChevronsLeftXlRegularIcon, LabelPairedChevronsRightCaptionBoldIcon, LabelPairedChevronsRightCaptionFillIcon, LabelPairedChevronsRightCaptionRegularIcon, LabelPairedChevronsRightLgBoldIcon, LabelPairedChevronsRightLgFillIcon, LabelPairedChevronsRightLgRegularIcon, LabelPairedChevronsRightMdBoldIcon, LabelPairedChevronsRightMdFillIcon, LabelPairedChevronsRightMdRegularIcon, LabelPairedChevronsRightSmBoldIcon, LabelPairedChevronsRightSmFillIcon, LabelPairedChevronsRightSmRegularIcon, LabelPairedChevronsRightXlBoldIcon, LabelPairedChevronsRightXlFillIcon, LabelPairedChevronsRightXlRegularIcon, LabelPairedChevronsUpCaptionBoldIcon, LabelPairedChevronsUpCaptionFillIcon, LabelPairedChevronsUpCaptionRegularIcon, LabelPairedChevronsUpLgBoldIcon, LabelPairedChevronsUpLgFillIcon, LabelPairedChevronsUpLgRegularIcon, LabelPairedChevronsUpMdBoldIcon, LabelPairedChevronsUpMdFillIcon, LabelPairedChevronsUpMdRegularIcon, LabelPairedChevronsUpSmBoldIcon, LabelPairedChevronsUpSmFillIcon, LabelPairedChevronsUpSmRegularIcon, LabelPairedChevronsUpXlBoldIcon, LabelPairedChevronsUpXlFillIcon, LabelPairedChevronsUpXlRegularIcon, LabelPairedCircleArrowDownCaptionBoldIcon, LabelPairedCircleArrowDownCaptionFillIcon, LabelPairedCircleArrowDownCaptionRegularIcon, LabelPairedCircleArrowDownLeftCaptionBoldIcon, LabelPairedCircleArrowDownLeftCaptionFillIcon, LabelPairedCircleArrowDownLeftCaptionRegularIcon, LabelPairedCircleArrowDownLeftLgBoldIcon, LabelPairedCircleArrowDownLeftLgFillIcon, LabelPairedCircleArrowDownLeftLgRegularIcon, LabelPairedCircleArrowDownLeftMdBoldIcon, LabelPairedCircleArrowDownLeftMdFillIcon, LabelPairedCircleArrowDownLeftMdRegularIcon, LabelPairedCircleArrowDownLeftSmBoldIcon, LabelPairedCircleArrowDownLeftSmFillIcon, LabelPairedCircleArrowDownLeftSmRegularIcon, LabelPairedCircleArrowDownLeftXlBoldIcon, LabelPairedCircleArrowDownLeftXlFillIcon, LabelPairedCircleArrowDownLeftXlRegularIcon, LabelPairedCircleArrowDownLgBoldIcon, LabelPairedCircleArrowDownLgFillIcon, LabelPairedCircleArrowDownLgRegularIcon, LabelPairedCircleArrowDownMdBoldIcon, LabelPairedCircleArrowDownMdFillIcon, LabelPairedCircleArrowDownMdRegularIcon, LabelPairedCircleArrowDownRightCaptionBoldIcon, LabelPairedCircleArrowDownRightCaptionFillIcon, LabelPairedCircleArrowDownRightCaptionRegularIcon, LabelPairedCircleArrowDownRightLgBoldIcon, LabelPairedCircleArrowDownRightLgFillIcon, LabelPairedCircleArrowDownRightLgRegularIcon, LabelPairedCircleArrowDownRightMdBoldIcon, LabelPairedCircleArrowDownRightMdFillIcon, LabelPairedCircleArrowDownRightMdRegularIcon, LabelPairedCircleArrowDownRightSmBoldIcon, LabelPairedCircleArrowDownRightSmFillIcon, LabelPairedCircleArrowDownRightXlBoldIcon, LabelPairedCircleArrowDownRightXlFillIcon, LabelPairedCircleArrowDownRightXlRegularIcon]

First, remove the icons that are already used by other tabs. Then from the remaining icons, select the best one that fits the context of sequential digit differ trading strategies.

The tab should be added to the hash array in the main.tsx file, and it should be added to the TAB_IDS array. Also add it to the DBOT_TABS constants with an appropriate index number that comes after the other More dropdown tabs.

After setting up the tab in the More dropdown, go to the "Over 2 / Under 7 Auto" tab and clone it partially. Do not clone the entire tab, but clone only the configuration component and the market cards component. Do not clone the strategy settings sections from the configuration.

Since you cloned the Over 2 / Under 7 Auto API, rename the cloned API from over_2_under_7_auto_api to FOUR_SEQUENTIAL_DIGIT_DIFFER_API. Also rename the "Over 2 / Under 7 Auto Configuration" to "4 Sequential Digit Differ Configuration".

=================================================================================================

Now let's move to the configuration modifications:

In the 4 Sequential Digit Differ Configuration component, copy only the following fields from the "Over 2 / Under 7 Auto Configuration":

1. **Market Selection** - Copy the market selector exactly as it is in the Over 2 / Under 7 Auto configuration. It should allow multiple market selection, just like in the Over 2 / Under 7 Auto tab.

2. **Run/Stop Button** - Copy the run/stop button functionality exactly as it is in the Over 2 / Under 7 Auto configuration. The run/stop button should work the same way - it should allow the user to start and stop the automatic trading system.

3. **Stake** - Copy the stake field exactly as it is in the Over 2 / Under 7 Auto configuration. This should have the same input behavior as the original stake field - it should accept positive decimal values.

4. **Duration in ticks** - Copy the duration in ticks field exactly as it is in the Over 2 / Under 7 Auto configuration. This should have the same input behavior as the original duration field.

5. **Risk Management** - Copy the entire risk management section exactly as it is in the Over 2 / Under 7 Auto configuration. This includes:
   - Enable Risk Management checkbox
   - Stake List field (when risk management is enabled)
   - Compounding Levels field (when risk management is enabled)
   - Reset button (when risk management is enabled)

**Do NOT copy the following from the Over 2 / Under 7 Auto Configuration:**
- "Over_2 Strategy Settings" section - Remove this completely
- "Under_7 Strategy Settings" section - Remove this completely
- Contract Type dropdown - Remove this completely
- Over Barrier field - Remove this completely
- Under Barrier field - Remove this completely
- All condition settings (Condition 1, Condition 2, Condition 3, Condition 4) - Remove these completely

The configuration should only contain: Market Selection, Run/Stop Button, Stake, Duration in ticks, and Risk Management (with Stake List, Compounding Levels, and Reset button when enabled).

Keep all the risk management system fields exactly as they are - stake, duration in ticks, enable risk management, stake list, compounding levels. All of these should remain in the configuration exactly as they are in the Over 2 / Under 7 Auto configuration. Copy the risk management system exactly as it is, do not modify it.

Keep the run/stop button functionality exactly as it is in the Over 2 / Under 7 Auto configuration. The run/stop button should work the same way - it should allow the user to start and stop the automatic trading system.

=================================================================================================

Now let's move to the card modifications:

In the market cards you cloned from the Over 2 / Under 7 Auto tab, you need to make some modifications:

1. **Remove the percentage bar** - Remove the percentage bar completely since we are not using the bars anymore. Remove the bar container and all bar-related SCSS and logic. The cards should not display any percentage bars.

2. **Keep only the last 10 digits row** - Keep only the last 10 digits row and the exact SCSS for the small boxes. Copy the exact SCSS styling for the digit boxes from the Over 2 / Under 7 Auto market cards. The digit boxes should have the same shape, size, and styling as they appear in the Over 2 / Under 7 Auto tab.

3. **Modify the button** - Copy the button from the Over 2 / Under 7 Auto market cards, but change the button text to "Differs". The button should maintain the same trade transitions (loading, won, lost states) as in the Over 2 / Under 7 Auto tab. The button should show:
   - "Differs" as the default text when no trade is active
   - Loading animation when a trade is being placed
   - "Won" text with success color class when the trade wins
   - "Lost" text with coral red color class when the trade loses

The cards should display only:
- Card header with market name and close button
- Last 10 digits row (with the exact SCSS for small boxes)
- Differs button (with same trade transitions)

The cards should NOT display:
- Percentage bars
- Any strategy-specific indicators
- Any condition met indicators

=================================================================================================

Now let's move to the sequential digit differ logic:

The system will analyze the last 10 digits displayed on each market card. The system checks if the last 4 digits form a sequential pattern (either ascending or descending).

**Ascending Order Logic:**

If the last 4 digits are in ascending order (each digit is exactly 1 more than the previous digit), the system purchases a "Differs" contract with a barrier equal to the last digit + 1.

**Examples:**
- If the last 4 digits are 1, 2, 3, 4, the system purchases a Differs contract with barrier 5 (last digit 4 + 1 = 5).
- If the last 4 digits are 3, 4, 5, 6, the system purchases a Differs contract with barrier 7 (last digit 6 + 1 = 7).
- If the last 4 digits are 0, 1, 2, 3, the system purchases a Differs contract with barrier 4 (last digit 3 + 1 = 4).

**Descending Order Logic:**

If the last 4 digits are in descending order (each digit is exactly 1 less than the previous digit), the system purchases a "Differs" contract with a barrier equal to the last digit - 1.

**Examples:**
- If the last 4 digits are 5, 4, 3, 2, the system purchases a Differs contract with barrier 1 (last digit 2 - 1 = 1).
- If the last 4 digits are 4, 3, 2, 1, the system purchases a Differs contract with barrier 0 (last digit 1 - 1 = 0).
- If the last 4 digits are 7, 6, 5, 4, the system purchases a Differs contract with barrier 3 (last digit 4 - 1 = 3).

**Edge Cases - Ignore Invalid Barriers:**

The system must ignore patterns that would result in invalid barriers:

1. **Ascending Order Edge Case:** If the last digit is 9, ignore the pattern because the next digit would be 10, and in Deriv we don't have a barrier more than 9.

   **Examples:**
   - If the last 4 digits are 6, 7, 8, 9, ignore this pattern (last digit is 9, next would be 10, which is invalid).
   - If the last 4 digits are 5, 6, 7, 8, the system purchases a Differs contract with barrier 9 (last digit 8 + 1 = 9, which is valid).

2. **Descending Order Edge Case:** If the last digit is 0, ignore the pattern because the previous digit would be -1, and in Deriv we cannot have such a barrier.

   **Examples:**
   - If the last 4 digits are 3, 2, 1, 0, ignore this pattern (last digit is 0, previous would be -1, which is invalid).
   - If the last 4 digits are 4, 3, 2, 1, the system purchases a Differs contract with barrier 0 (last digit 1 - 1 = 0, which is valid).

**Pattern Detection Algorithm:**

For each market, the system continuously monitors the last 10 digits. The system checks the last 4 digits (positions 7, 8, 9, 10 from the end, where position 10 is the most recent digit).

1. **Check for Ascending Pattern:**
   - Extract the last 4 digits: [d7, d8, d9, d10]
   - Check if d8 = d7 + 1 AND d9 = d8 + 1 AND d10 = d9 + 1
   - If true AND d10 < 9, purchase Differs contract with barrier = d10 + 1
   - If true AND d10 = 9, ignore the pattern (invalid barrier)

2. **Check for Descending Pattern:**
   - Extract the last 4 digits: [d7, d8, d9, d10]
   - Check if d8 = d7 - 1 AND d9 = d8 - 1 AND d10 = d9 - 1
   - If true AND d10 > 0, purchase Differs contract with barrier = d10 - 1
   - If true AND d10 = 0, ignore the pattern (invalid barrier)

**Important:** The system should check for both ascending and descending patterns on every new tick. If a pattern is detected, the system immediately places a Differs trade with the calculated barrier. The system should only place one trade per pattern detection - it should not place multiple trades for the same pattern.

=================================================================================================

Now let's move to the trading rules and constraints:

**Rule 1: One Trade Per Pattern Detection**

The system should place only one trade when a sequential pattern is detected. After placing a trade, the system should wait for a new pattern to be detected before placing another trade. This prevents the system from placing multiple trades for the same pattern.

**Rule 2: Automatic Trade Placement**

When a sequential pattern is detected and the barrier is valid (not 9 for ascending, not 0 for descending), the system automatically places a Differs contract. The system does not wait for user input - it places trades automatically when the run button is active.

**Rule 3: Trade State Management**

The button should show the same trade transitions as in the Over 2 / Under 7 Auto tab:
- "Differs" - Default state when no trade is active
- Loading animation - When a trade is being placed
- "Won" with success color class - When the trade wins
- "Lost" with coral red color class - When the trade loses

After showing won or lost, the button should return to "Differs" state and wait for the next pattern detection.

**Rule 4: Single Trade at a Time**

Only 1 trade should be placed at a time per market to ensure proper state management and to determine the fate of the next contract correctly. This is especially important when risk management is enabled so that the next trades take the correct stake and there are no race conditions. Even when risk management is disabled, only 1 trade should be placed at a time per market to ensure proper state management.

**Rule 5: Reset Button Functionality**

The Reset button in the configuration should reset:
- All risk management counters
- Any other internal state that tracks trading history

The run button should be attached to the reset button, so when the tab is run, it will automatically reset all counters. This is important - do not exclude this functionality.

=================================================================================================

Now let's move to the run panel integration:

The tab needs to be added to the run panel so that the run panel will appear on this new tab. Go to the run-panel.tsx file and add the new tab constant to the array of tabs that show the run panel. Look at the section where it shows the array of tabs that display the run panel, and add the new tab constant (like FOUR_SEQUENTIAL_DIGIT_DIFFER) to this array, just like how the other tabs are added.

When Differs trades are placed automatically, they should appear in the run panel and update with won or lost states, just like in the Over 2 / Under 7 Auto tab.

=================================================================================================

Additional requirements:

All the configurations the user sets should be persisted in the localStorage as it happens in the Over 2 / Under 7 Auto tab. The storage should be separate from the Over 2 / Under 7 Auto tab storage so they don't interfere with each other. Create a new storage utility file similar to the Over 2 / Under 7 Auto storage utility, but with different storage keys (like 'four_sequential_digit_differ_' prefix instead of 'over_2_under_7_auto_' prefix).

The same trading functionality and run panel integration should be maintained, just like in the Over 2 / Under 7 Auto tab. When Differs trades are placed automatically, they should appear in the run panel and update with won or lost states.

The same card animations for placed contracts and the lost and won contract updates should be maintained. When Differs trades are placed automatically, the button should show loading, then update to won or lost with the appropriate colors.

The market subscription management should work the same way as in the Over 2 / Under 7 Auto tab, maintaining the same WebSocket connection and data flow. The system should subscribe to all selected markets' data simultaneously.

The color classes used should be consistent with the rest of the application - success color class for won trades, and coral red color class for lost trades and inactive states. Do not hardcode colors, use the proper color classes from the tailwind.config.js file.

The responsive design should be maintained - the same responsive behavior as the Over 2 / Under 7 Auto tab. The cards should display multiple markets horizontally, just like in the Over 2 / Under 7 Auto tab. The responsive design should be maintained - 5 cards on desktop, 2 cards on tablet, 1 card on mobile.

The same 1 trade at a time functionality should be maintained to ensure proper state management and prevent race conditions, especially when risk management is enabled.

The run/stop button in the configuration should work exactly as it does in the Over 2 / Under 7 Auto configuration. When the run button is clicked, the automatic trading system starts. When the stop button is clicked, the automatic trading system stops and no more trades are placed until the run button is clicked again.

The tab should be added to the main.tsx file's ID system so that it will persist on refreshing the page, just like other More tabs behave. When you refresh the page, the tab should persist and remain selected.

You need to study how Differs contracts are placed. You can learn from the Bot Builder tab or the Differs tab to understand how Differs trades are placed. The system should place Differs contracts with the calculated barrier value when a sequential pattern is detected.

=================================================================================================

After understanding the Over 2 / Under 7 Auto tab that you are going to clone partially (only the configuration with market selection, run/stop button, stake, duration, and risk management, and the market cards with only the last 10 digits row and button), its configurations, components, SCSS, and functionality in trading, managing the market data, colors, subscription management, and understanding how Differs contracts are placed, and understanding this prompt that I have said and all the new changes (sequential pattern detection logic for ascending and descending orders, edge case handling for invalid barriers, and automatic Differs trade placement), build up the plan to do the job.

```
