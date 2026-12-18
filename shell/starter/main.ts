robot.elecfreaksCuteBot.start()
basic.showIcon(IconNames.Happy)
basic.forever(function () {
    if (robot.obstacleDistance() < 10) {
        robot.motorTank(-50, 50, 400)
    } else {
        robot.motorTank(60, 60)
    }
})
